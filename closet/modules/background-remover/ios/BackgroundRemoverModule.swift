import ExpoModulesCore
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

// 옷 사진에서 배경을 지우고 옷만 남긴 투명 PNG를 만든다 (iOS 17+, 기기 안에서 처리)
// 후보 두 장: plain(그대로) / noShadow(옷에 붙은 그림자까지 지움). 어느 쪽이 깨끗한지는 서버(Gemini)가 검증해서 고름
public class BackgroundRemoverModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackgroundRemover")

    Constant("isSupported") { () -> Bool in
      if #available(iOS 17.0, *) { return true }
      return false
    }

    // { plain, noShadow? } (둘 다 file:// PNG). 그림자로 보이는 게 없으면 noShadow 없음. 지원 안 하거나 실패하면 nil
    AsyncFunction("cutoutCandidatesAsync") { (uri: String) -> [String: String]? in
      guard #available(iOS 17.0, *) else { return nil }
      do {
        return try Self.candidates(uri: uri)
      } catch {
        return nil
      }
    }
  }

  @available(iOS 17.0, *)
  private static func candidates(uri: String) throws -> [String: String]? {
    guard let url = URL(string: uri),
          let input = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else { return nil }

    let handler = VNImageRequestHandler(ciImage: input)
    let request = VNGenerateForegroundInstanceMaskRequest()
    try handler.perform([request])
    guard let result = request.results?.first, !result.allInstances.isEmpty else { return nil }

    // 발·폰 등이 같이 잡히면 가장 큰 물체(= 옷) 하나만 남긴다
    let instance = largestInstance(in: result)
    let maskBuf = try result.generateScaledMaskForImage(forInstances: IndexSet(integer: instance), from: handler)

    // 원본 픽셀(RGBA)과 같은 크기의 마스크(0~1)
    let w = Int(input.extent.width), h = Int(input.extent.height)
    var rgba = [UInt8](repeating: 0, count: w * h * 4)
    CIContext().render(input, toBitmap: &rgba, rowBytes: w * 4, bounds: input.extent, format: .RGBA8, colorSpace: CGColorSpaceCreateDeviceRGB())
    var mask = [Float](repeating: 0, count: w * h)
    CVPixelBufferLockBaseAddress(maskBuf, .readOnly)
    if let base = CVPixelBufferGetBaseAddress(maskBuf) {
      let stride = CVPixelBufferGetBytesPerRow(maskBuf)
      for y in 0..<h {
        let row = base.advanced(by: y * stride).assumingMemoryBound(to: Float32.self)
        for x in 0..<w { mask[y * w + x] = row[x] }
      }
    }
    CVPixelBufferUnlockBaseAddress(maskBuf, .readOnly)

    guard let plain = try writePNG(rgba: rgba, alpha: mask, w: w, h: h) else { return nil }
    var out = ["plain": plain]
    let shadow = shadowPixels(rgba: rgba, mask: mask, w: w, h: h)
    let inside = mask.reduce(0) { $0 + ($1 > 0.5 ? 1 : 0) }
    if shadow.count > inside / 200 { // 0.5% 넘게 지울 게 있을 때만 두 번째 후보
      var alpha = mask
      for i in shadow { alpha[i] = 0 }
      if let noShadow = try writePNG(rgba: rgba, alpha: alpha, w: w, h: h) { out["noShadow"] = noShadow }
    }
    return out
  }

  /// 그림자로 보이는 픽셀 번호들.
  /// 그림자 = 배경색을 그대로 어둡게 한 색(p ≈ s·bg) + 옷 대표색과는 다른 색 + 바깥 가장자리에서 이어진 것.
  /// 회색 소매처럼 색만으로는 그림자와 구분 안 되는 옷 부분도 걸릴 수 있어서, 이 후보는 서버 검증을 통과해야만 쓰임
  static func shadowPixels(rgba: [UInt8], mask: [Float], w: Int, h: Int) -> [Int] {
    var bg = [Double](repeating: 0, count: 3), nbg = 0.0
    var inside: [[UInt8]] = [[], [], []]
    for i in stride(from: 0, to: w * h, by: 3) {
      if mask[i] < 0.05 { for c in 0..<3 { bg[c] += Double(rgba[i * 4 + c]) }; nbg += 1 }
      else if mask[i] > 0.95 { for c in 0..<3 { inside[c].append(rgba[i * 4 + c]) } }
    }
    guard nbg > 0, !inside[0].isEmpty else { return [] }
    bg = bg.map { $0 / nbg }
    let garment = inside.map { Double($0.sorted()[$0.count / 2]) } // 중앙값: 로고·무늬에 덜 흔들림
    let bgLen2 = bg[0] * bg[0] + bg[1] * bg[1] + bg[2] * bg[2]

    func isShadow(_ i: Int) -> Bool {
      let r = Double(rgba[i * 4]), g = Double(rgba[i * 4 + 1]), b = Double(rgba[i * 4 + 2])
      let s = (r * bg[0] + g * bg[1] + b * bg[2]) / bgLen2
      guard s >= 0.35, s <= 0.97 else { return false }
      let resid = ((r - s * bg[0]) * (r - s * bg[0]) + (g - s * bg[1]) * (g - s * bg[1]) + (b - s * bg[2]) * (b - s * bg[2])).squareRoot() / 255
      let toGarment = ((r - garment[0]) * (r - garment[0]) + (g - garment[1]) * (g - garment[1]) + (b - garment[2]) * (b - garment[2])).squareRoot() / 255
      return resid < 0.05 && toGarment > 0.18
    }

    var removed = [Bool](repeating: false, count: w * h)
    var queue: [Int] = []
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        guard mask[i] > 0.5 else { continue }
        let edge = x == 0 || y == 0 || x == w - 1 || y == h - 1
          || mask[i - 1] <= 0.5 || mask[i + 1] <= 0.5 || mask[i - w] <= 0.5 || mask[i + w] <= 0.5
        if edge && isShadow(i) { removed[i] = true; queue.append(i) }
      }
    }
    var head = 0
    while head < queue.count {
      let i = queue[head]; head += 1
      let x = i % w, y = i / w
      for (nx, ny) in [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)] where nx >= 0 && ny >= 0 && nx < w && ny < h {
        let j = ny * w + nx
        if !removed[j], mask[j] > 0.05, isShadow(j) { removed[j] = true; queue.append(j) }
      }
    }
    return queue
  }

  /// 알파를 적용해 옷 영역만 잘라낸 PNG (옷걸이 고리처럼 위로 튀어나온 가는 부분은 잘라냄)
  private static func writePNG(rgba: [UInt8], alpha: [Float], w: Int, h: Int) throws -> String? {
    var solid = [UInt8](repeating: 0, count: w * h) // 고리 판단용 흑백 (255 = 옷)
    var minX = w, maxX = -1, minY = h, maxY = -1
    for y in 0..<h {
      for x in 0..<w where alpha[y * w + x] > 0.5 {
        solid[y * w + x] = 255
        minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y)
      }
    }
    guard maxX >= minX else { return nil }
    let cut = solid.withUnsafeBytes { thinTopFraction(base: $0.baseAddress!, width: w, height: h, stride: w, label: 255) }
    let top = minY + Int(CGFloat(maxY - minY + 1) * cut)

    let cw = maxX - minX + 1, ch = maxY - top + 1
    var out = [UInt8](repeating: 0, count: cw * ch * 4)
    for y in 0..<ch {
      for x in 0..<cw {
        let i = (y + top) * w + (x + minX), o = (y * cw + x) * 4
        let a = max(0, min(1, alpha[i]))
        // 투명한 곳의 색은 연회색: 투명도를 무시하고 보는 쪽(검증하는 Gemini)에서도 검은 옷이 배경에 묻히지 않게
        for c in 0..<3 { out[o + c] = a > 0 ? rgba[i * 4 + c] : 244 }
        out[o + 3] = UInt8(a * 255)
      }
    }
    // premultiplied로 그리면 투명한 곳 색이 0(검정)이 되어서, 알파를 따로 둔(straight) 이미지로 바로 만듦
    guard let provider = CGDataProvider(data: Data(out) as CFData),
          let cg = CGImage(width: cw, height: ch, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: cw * 4,
                           space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                           provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent) else { return nil }

    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).png")
    guard let dest = CGImageDestinationCreateWithURL(file as CFURL, UTType.png.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(dest, cg, nil)
    guard CGImageDestinationFinalize(dest) else { return nil }
    return file.absoluteString
  }

  /// 마스크에서 픽셀 수가 가장 많은 인스턴스 번호 (0은 배경)
  @available(iOS 17.0, *)
  private static func largestInstance(in result: VNInstanceMaskObservation) -> Int {
    let mask = result.instanceMask
    CVPixelBufferLockBaseAddress(mask, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }

    guard let base = CVPixelBufferGetBaseAddress(mask) else { return result.allInstances.first ?? 1 }
    let width = CVPixelBufferGetWidth(mask)
    let height = CVPixelBufferGetHeight(mask)
    let stride = CVPixelBufferGetBytesPerRow(mask)

    var counts = [Int](repeating: 0, count: 256)
    for y in 0..<height {
      let row = base.advanced(by: y * stride).assumingMemoryBound(to: UInt8.self)
      for x in 0..<width { counts[Int(row[x])] += 1 }
    }
    return result.allInstances.max { counts[$0] < counts[$1] } ?? 1
  }

  /// 몸통 = 사진 짧은 변의 4%짜리 정사각형이 통째로 들어가는 곳. 그보다 위에 있는 부분(옷걸이 고리처럼 가는 것)의 높이 비율.
  /// shortcut: 위쪽만 보므로 옆으로 삐져나온 옷걸이 어깨선이나 두꺼운 플라스틱 고리는 남고, 캐미솔 끈처럼 가는 옷 부분은 같이 잘림.
  /// 이런 경우가 잦으면 옷걸이를 따로 찾는 세그멘테이션 모델로 바꾸기
  static func thinTopFraction(base: UnsafeRawPointer, width: Int, height: Int, stride: Int, label: UInt8) -> CGFloat {
    let side = 2 * max(2, min(width, height) / 50) + 1
    let has = { (y: Int, x: Int) in base.load(fromByteOffset: y * stride + x, as: UInt8.self) == label }

    var colRun = [Int](repeating: 0, count: width) // 가로 side칸이 꽉 찬 줄이 세로로 몇 줄 이어졌는지
    var top = -1, body = -1
    rows: for y in 0..<height {
      var run = 0
      for x in 0..<width {
        run = has(y, x) ? run + 1 : 0
        if run > 0 && top < 0 { top = y }
        colRun[x] = run >= side ? colRun[x] + 1 : 0
        if colRun[x] >= side { body = y - side + 1; break rows }
      }
    }
    guard top >= 0, body > top else { return 0 }

    var bottom = height - 1
    while bottom > body, !(0..<width).contains(where: { has(bottom, $0) }) { bottom -= 1 }
    let fraction = CGFloat(body - top) / CGFloat(bottom - top + 1)
    return fraction <= 0.35 ? fraction : 0 // 옷의 1/3 넘게 잘린다면 잘못 본 것 → 안 자름
  }
}
