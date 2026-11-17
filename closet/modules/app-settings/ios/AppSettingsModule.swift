import ExpoModulesCore
import UIKit

// 설정 앱의 "dripcast → 알림" 화면을 바로 연다 (iOS 16+의 공식 주소).
// React Native의 Linking.openSettings()는 앱 설정 주소라, iOS가 설정 앱 첫 화면이나 마지막으로 보던 화면에서 열기도 함
public class AppSettingsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppSettings")

    // 열었으면 true
    AsyncFunction("openNotificationSettingsAsync") { (promise: Promise) in
      guard let url = URL(string: UIApplication.openNotificationSettingsURLString) else {
        promise.resolve(false)
        return
      }
      UIApplication.shared.open(url) { opened in promise.resolve(opened) }
    }.runOnQueue(.main)
  }
}
