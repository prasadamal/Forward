Pod::Spec.new do |s|
  s.name           = 'ForwardSecureClipboard'
  s.version        = '0.1.0'
  s.summary        = 'Forward: copies secrets this-device-only, with an expiry.'
  s.description    = s.summary
  s.author         = 'Forward'
  s.homepage       = 'https://github.com/prasadamal/Forward'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.{h,m,swift}'
end
