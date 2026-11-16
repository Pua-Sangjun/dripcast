import ExpoModulesCore
import Vision
import CoreImage

// 전신 사진에서 관절을 찾아 체형 비율을 계산한다 (기기 안에서만, 사진은 밖으로 안 나감)
// 관절은 뼈 위치라 어깨 넓이·다리 길이 비율은 믿을 만하지만, 체격(살)과 키는 알 수 없음 → 그건 직접 입력
public class BodyAnalyzerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BodyAnalyzer")

    // { shoulderHip, legTorso?, ms } 또는 { error: "no_person" | "no_torso" | "bad_image" }
    AsyncFunction("analyzeAsync") { (uri: String) -> [String: Any] in
      guard let url = URL(string: uri),
            let image = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else { return ["error": "bad_image"] }
      let started = Date()
      let request = VNDetectHumanBodyPoseRequest()
      try VNImageRequestHandler(ciImage: image).perform([request])
      guard let body = request.results?.first, let points = try? body.recognizedPoints(.all) else { return ["error": "no_person"] }

      // 정규화 좌표 → 픽셀 (가로세로 비율이 달라 거리 계산은 픽셀로)
      let w = image.extent.width, h = image.extent.height
      var p: [VNHumanBodyPoseObservation.JointName: CGPoint] = [:]
      for (name, point) in points where point.confidence > 0.3 {
        p[name] = CGPoint(x: point.location.x * w, y: point.location.y * h)
      }
      guard let ls = p[.leftShoulder], let rs = p[.rightShoulder], let lh = p[.leftHip], let rh = p[.rightHip] else {
        return ["error": "no_torso"]
      }

      let dist = { (a: CGPoint, b: CGPoint) in Double(hypot(a.x - b.x, a.y - b.y)) }
      let mid = { (a: CGPoint, b: CGPoint) in CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2) }
      var result: [String: Any] = ["shoulderHip": dist(ls, rs) / dist(lh, rh)]

      // 다리는 무릎·발목까지 보여야 계산 (허벅지에서 잘린 사진이면 빠짐)
      let torso = dist(mid(ls, rs), mid(lh, rh))
      let legs = [(p[.leftHip], p[.leftKnee], p[.leftAnkle]), (p[.rightHip], p[.rightKnee], p[.rightAnkle])]
        .compactMap { hip, knee, ankle -> Double? in
          guard let hip, let knee, let ankle else { return nil }
          return dist(hip, knee) + dist(knee, ankle)
        }
      if !legs.isEmpty, torso > 0 { result["legTorso"] = legs.reduce(0, +) / Double(legs.count) / torso }

      result["ms"] = Int(Date().timeIntervalSince(started) * 1000)
      return result
    }
  }
}
