Pod::Spec.new do |s|
  s.name           = 'BackgroundRemover'
  s.version        = '1.0.0'
  s.summary        = 'On-device garment background removal'
  s.description    = 'Removes photo background with Vision (iOS 17+), keeping the largest foreground instance'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
