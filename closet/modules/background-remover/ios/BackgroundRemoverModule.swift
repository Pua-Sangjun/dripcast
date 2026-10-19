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

    let image = CIImage(cvPixelBuffer: masked)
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
}
