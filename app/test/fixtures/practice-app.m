// 開き直しのテストで相手にする、画面のない練習用のアプリ（test/restart-app.test.mjs が作る）。
// 終了を頼まれたときの動きは、隣の mode.txt（now・cancel・later）で決める。起動と終了は、隣の app.log に書く。
#import <Cocoa/Cocoa.h>
static NSString *near(NSString *name) { return [[NSBundle.mainBundle.bundlePath stringByDeletingLastPathComponent] stringByAppendingPathComponent:name]; }
static void note(NSString *text) {
  NSString *file = near(@"app.log");
  NSString *old = [NSString stringWithContentsOfFile:file encoding:NSUTF8StringEncoding error:nil] ?: @"";
  [[old stringByAppendingFormat:@"%d %@\n", getpid(), text] writeToFile:file atomically:YES encoding:NSUTF8StringEncoding error:nil];
}
@interface Delegate : NSObject <NSApplicationDelegate>
@end
@implementation Delegate
- (void)applicationDidFinishLaunching:(NSNotification *)n {
  note([@"launched " stringByAppendingString:[[NSProcessInfo.processInfo.environment.allKeys sortedArrayUsingSelector:@selector(compare:)] componentsJoinedByString:@","]]);
}
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
  NSString *mode = [[NSString stringWithContentsOfFile:near(@"mode.txt") encoding:NSUTF8StringEncoding error:nil] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  note([@"asked " stringByAppendingString:mode ?: @""]);
  if ([mode isEqual:@"cancel"]) return NSTerminateCancel;
  if ([mode isEqual:@"later"]) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ [NSApp replyToApplicationShouldTerminate:YES]; });
    return NSTerminateLater;
  }
  return NSTerminateNow;
}
@end
int main() {
  @autoreleasepool {
    Delegate *delegate = [Delegate new];
    NSApplication.sharedApplication.delegate = delegate;
    [NSApplication.sharedApplication run];
  }
  return 0;
}
