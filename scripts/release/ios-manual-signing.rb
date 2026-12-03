# Switches the Release configuration of each target to manual App Store signing, in the
# working copy only (CI). The checked-in project keeps automatic signing for development.
#
#   bundle exec ruby scripts/release/ios-manual-signing.rb ios/NavigatorApp.xcodeproj <team id> \
#       NavigatorApp=<profile uuid> NavigatorLiveActivityExtension=<profile uuid>
require 'xcodeproj'

project_path, team, *pairs = ARGV
abort 'usage: ios-manual-signing.rb <project> <team> Target=uuid…' if project_path.nil? || team.nil? || pairs.empty?
profiles = pairs.to_h { |p| p.split('=', 2) }

project = Xcodeproj::Project.open(project_path)
profiles.each do |target_name, uuid|
  target = project.targets.find { |t| t.name == target_name } or abort "No target #{target_name}"
  config = target.build_configurations.find { |c| c.name == 'Release' } or abort "No Release configuration on #{target_name}"
  config.build_settings.merge!(
    'CODE_SIGN_STYLE' => 'Manual',
    'DEVELOPMENT_TEAM' => team,
    'CODE_SIGN_IDENTITY' => 'Apple Distribution',
    'CODE_SIGN_IDENTITY[sdk=iphoneos*]' => 'Apple Distribution',
    'PROVISIONING_PROFILE_SPECIFIER' => uuid
  )
  puts "#{target_name}: manual, #{uuid}"
end
project.save
