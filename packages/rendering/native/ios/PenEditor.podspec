require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name = 'PenEditor'
  s.version = package['version']
  s.summary = 'React Native bindings for the Pen editor'
  s.homepage = 'https://github.com/input-systems/pen'
  s.license = 'MIT'
  s.author = 'Input'
  s.source = { git: 'https://github.com/input-systems/pen.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.dependency 'ExpoModulesCore'
  s.static_framework = true
  s.source_files = ['PenEditorModule.swift', 'PenApple/*.swift']
end
