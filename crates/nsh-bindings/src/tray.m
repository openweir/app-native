#import <AppKit/AppKit.h>

// nsh owns the NSStatusItem and its menu. Its title API cannot set a font
// or line height, so style only our own matching AppKit button. Keep nsh's
// one-line title if AppKit does not expose the button in this app's windows.
static BOOL matches(NSStatusBarButton *button, NSString *tip) {
    // AppKit can keep a retired button alive when the tray is recreated.
    // Also reject queued updates after switching to icon-only.
    return button.window.isVisible && button.title.length && button.imagePosition != NSImageOnly
        && [button.toolTip isEqual:tip];
}

static NSStatusBarButton *findButton(NSView *view, NSString *tip) {
    if ([view isKindOfClass:NSStatusBarButton.class]) {
        NSStatusBarButton *button = (NSStatusBarButton *)view;
        return matches(button, tip) ? button : nil;
    }
    for (NSView *child in view.subviews) {
        NSStatusBarButton *match = findButton(child, tip);
        if (match) return match;
    }
    return nil;
}

static void stackRates(NSString *tip, NSString *up, NSString *down) {
    static __weak NSStatusBarButton *cached;
    NSStatusBarButton *button = cached;
    if (!matches(button, tip)) {
        button = nil;
        for (NSWindow *window in NSApp.windows) {
            if (!window.isVisible) continue;
            button = findButton(window.contentView, tip);
            if (button) break;
        }
        cached = button;
    }
    if (!button) return;
    NSMutableParagraphStyle *style = [NSMutableParagraphStyle new];
    style.minimumLineHeight = style.maximumLineHeight = 10;
    style.alignment = NSTextAlignmentRight;
    NSString *text = [NSString stringWithFormat:@"%@\n%@", up, down];
    button.attributedTitle = [[NSAttributedString alloc] initWithString:text attributes:@{
        NSFontAttributeName: [NSFont monospacedSystemFontOfSize:8.5 weight:NSFontWeightLight],
        NSParagraphStyleAttributeName: style,
        // AppKit uses the first line's baseline to position status titles.
        NSBaselineOffsetAttributeName: @(-4),
        NSForegroundColorAttributeName: NSColor.labelColor,
    }];
    button.accessibilityLabel = [NSString stringWithFormat:@"%@, %@, %@", tip, up, down];
}

void openweir_stack_rates(const char *tooltip, const char *upload, const char *download) {
    NSString *tip = @(tooltip), *up = @(upload), *down = @(download);
    // The engine batches Tray.set on the main thread at the next frame.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 30 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        stackRates(tip, up, down);
    });
}
