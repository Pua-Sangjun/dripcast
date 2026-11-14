import ExpoModulesCore
import Vision
import CoreImage
import UIKit

// 옷 사진에서 배경을 지우고 옷만 남긴 투명 PNG를 만든다 (iOS 17+, 기기 안에서 처리)
public class BackgroundRemoverModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackgroundRemover")

    Constant("isSupported") { () -> Bool in
      if #available(iOS 17.0, *) { return true }
      return false
    }

    // 성공하면 잘라낸 PNG의 file:// URI, 지원하지 않거나 실패하면 nil
    AsyncFunction("removeBackgroundAsync") { (uri: String) -> String? in
      guard #available(iOS 17.0, *) else { return nil }
      do {
        return try Self.cutout(uri: uri)
      } catch {
        return nil
      }
    }
  }

  @available(iOS 17.0, *)
  private static func cutout(uri: String) throws -> String? {
    guard let url = URL(string: uri),
          let input = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else { return nil }

    let handler = VNImageRequestHandler(ciImage: input)
    let request = VNGenerateForegroundInstanceMaskRequest()
    try handler.perform([request])
    guard let result = request.results?.first, !result.allInstances.isEmpty else { return nil }

    // 발·폰 등이 같이 잡히면 가장 큰 물체(= 옷) 하나만 남긴다
    let instance = largestInstance(in: result)
    let masked = try result.generateMaskedImage(
      ofInstances: IndexSet(integer: instance), from: handler, croppedToInstancesExtent: true)

    var image = CIImage(cvPixelBuffer: masked)
    // 옷걸이에 걸고 찍으면 고리가 옷과 한 덩어리로 잡힘 → 옷 위로 튀어나온 가는 부분을 잘라냄
    let cut = thinTopFraction(in: result, instance: instance)
    if cut > 0 {
      let e = image.extent // Core Image는 아래가 원점이라 위쪽을 자르려면 높이만 줄이면 됨
      image = image.cropped(to: CGRect(x: e.minX, y: e.minY, width: e.width, height: e.height * (1 - cut)))
    }
    guard let cg = CIContext().createCGImage(image, from: image.extent),
          let png = UIImage(cgImage: cg).pngData() else { return nil }

    let out = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).png")
    try png.write(to: out)
    return out.absoluteString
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

  /// 옷 위쪽에서 잘라낼 높이 비율 (0이면 그대로)
  @available(iOS 17.0, *)
  private static func thinTopFraction(in result: VNInstanceMaskObservation, instance: Int) -> CGFloat {
    let mask = result.instanceMask
    CVPixelBufferLockBaseAddress(mask, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(mask) else { return 0 }
    return thinTopFraction(
      base: UnsafeRawPointer(base), width: CVPixelBufferGetWidth(mask), height: CVPixelBufferGetHeight(mask),
      stride: CVPixelBufferGetBytesPerRow(mask), label: UInt8(truncatingIfNeeded: instance))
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
