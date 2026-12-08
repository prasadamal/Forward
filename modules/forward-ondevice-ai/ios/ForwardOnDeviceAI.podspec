Pod::Spec.new do |s|
  s.name           = 'ForwardOnDeviceAI'
  s.version        = '0.1.0'
  s.summary        = 'Forward: answers from the phone’s own Apple Intelligence model (never a cloud model).'
  s.description    = s.summary
  s.author         = 'Forward'
  s.homepage       = 'https://github.com/prasadamal/Forward'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  # FoundationModels is weak-linked so the app still launches on iOS versions without it.
  s.weak_frameworks = 'FoundationModels'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.{h,m,swift}'
end
