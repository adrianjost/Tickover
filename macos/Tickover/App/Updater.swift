import AppKit
import Sparkle

/// Installs new versions published as GitHub releases, using Sparkle.
/// Only release builds from CI carry a feed URL; local builds never update themselves.
final class Updater: NSObject, @preconcurrency SPUStandardUserDriverDelegate {
  static let shared = Updater()

  private var controller: SPUStandardUpdaterController?

  func start() {
    guard controller == nil,
      let feed = Bundle.main.object(forInfoDictionaryKey: "SUFeedURL") as? String, !feed.isEmpty
    else { return }
    let controller = SPUStandardUpdaterController(
      startingUpdater: false, updaterDelegate: nil, userDriverDelegate: self)
    controller.startUpdater()
    self.controller = controller
  }

  /// "Check for Updates…", or nil when this build can't update itself.
  func menuItem() -> NSMenuItem? {
    guard let controller else { return nil }
    let item = NSMenuItem(
      title: "Check for Updates…",
      action: #selector(SPUStandardUpdaterController.checkForUpdates(_:)), keyEquivalent: "")
    item.target = controller
    return item
  }

  // Tickover lives in the menu bar, so an update found in the background has to bring it forward.
  var supportsGentleScheduledUpdateReminders: Bool { true }

  func standardUserDriverWillHandleShowingUpdate(
    _ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState
  ) {
    if handleShowingUpdate && !state.userInitiated {
      NSApp.activate()
    }
  }
}
