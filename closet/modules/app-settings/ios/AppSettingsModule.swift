import ExpoModulesCore
import UIKit

// React Native의 Linking.openSettings()는 앱 설정 주소라, iOS가 설정 앱 첫 화면이나 마지막으로 보던 화면에서 열기도 함
public class AppSettingsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppSettings")

    AsyncFunction("openNotificationSettingsAsync") { (promise: Promise) in
      guard let url = URL(string: UIApplication.openNotificationSettingsURLString) else {
        promise.resolve(false)
        return
      }
      UIApplication.shared.open(url) { opened in promise.resolve(opened) }
    }.runOnQueue(.main)
  }
}
