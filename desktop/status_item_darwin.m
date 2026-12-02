#import <AppKit/AppKit.h>

extern void macTrayClicked(void);

@interface CodexSwitchStatusTarget : NSObject
- (void)togglePanel:(id)sender;
@end

@implementation CodexSwitchStatusTarget
- (void)togglePanel:(id)sender {
    macTrayClicked();
}
@end

static NSStatusItem *statusItem;
static CodexSwitchStatusTarget *statusTarget;

void createStatusItem(const void *bytes, size_t length) {
    statusItem = [[[NSStatusBar systemStatusBar] statusItemWithLength:NSVariableStatusItemLength] retain];
    statusTarget = [[CodexSwitchStatusTarget alloc] init];
    NSStatusBarButton *button = statusItem.button;
    NSImage *mark = [[NSImage alloc] initWithData:[NSData dataWithBytes:bytes length:length]];
    mark.size = NSMakeSize(18, 18);
    mark.template = YES;
    button.image = mark;
    [mark release];
    button.imagePosition = NSImageLeft;
    button.target = statusTarget;
    button.action = @selector(togglePanel:);
    [button sendActionOn:NSEventMaskLeftMouseUp | NSEventMaskRightMouseUp];
    button.toolTip = @"Codex Switch";
}

void setStatusQuota(int remaining, const char *label, const char *tooltip) {
    NSStatusBarButton *button = statusItem.button;
    button.toolTip = [NSString stringWithUTF8String:tooltip];
    [button setAccessibilityLabel:button.toolTip];
    if (remaining < 0) {
        button.title = @"";
        return;
    }
    // Leave the mark and the percentage in the system's adaptive foreground.
    // The meter is an attachment so its track and fill can keep their own colors.
    const CGFloat width = 28, height = 5;
    NSImage *meter = [NSImage imageWithSize:NSMakeSize(width + 7, height) flipped:NO drawingHandler:^BOOL(NSRect bounds) {
        NSRect track = NSMakeRect(3, 0, width, height);
        [[NSColor colorWithSRGBRed:.45 green:.50 blue:.58 alpha:.46] setFill];
        [[NSBezierPath bezierPathWithRoundedRect:track xRadius:2.5 yRadius:2.5] fill];
        if (remaining > 0) {
            track.size.width = MAX(1, width * remaining / 100.0);
            NSColor *color = remaining <= 30
                ? [NSColor colorWithSRGBRed:.86 green:.57 blue:.21 alpha:1]
                : [NSColor colorWithSRGBRed:.39 green:.58 blue:.83 alpha:1];
            [color setFill];
            [[NSBezierPath bezierPathWithRoundedRect:track xRadius:2.5 yRadius:2.5] fill];
        }
        return YES;
    }];
    // Use a cell for a fixed point size and baseline on macOS 13 as well.
    NSTextAttachment *attachment = [[[NSTextAttachment alloc] init] autorelease];
    NSTextAttachmentCell *cell = [[[NSTextAttachmentCell alloc] initImageCell:meter] autorelease];
    attachment.attachmentCell = cell;
    NSMutableAttributedString *title = [[[NSMutableAttributedString alloc]
        initWithAttributedString:[NSAttributedString attributedStringWithAttachment:attachment]] autorelease];
    NSFont *font = [NSFont monospacedDigitSystemFontOfSize:[NSFont systemFontSizeForControlSize:NSControlSizeRegular]
                                                   weight:NSFontWeightMedium];
    NSAttributedString *value = [[[NSAttributedString alloc] initWithString:[NSString stringWithUTF8String:label]
        attributes:@{NSFontAttributeName:font, NSForegroundColorAttributeName:[NSColor labelColor]}] autorelease];
    [title appendAttributedString:value];
    [title addAttribute:NSBaselineOffsetAttributeName value:@3 range:NSMakeRange(0, 1)];
    button.attributedTitle = title;
}

int positionTrayPanel(void *handle) {
    NSWindow *panel = (NSWindow *)handle;
    NSStatusBarButton *button = statusItem.button;
    NSScreen *screen = button.window.screen ?: [NSScreen mainScreen];
    if (!screen) return 0;
    NSRect area = screen.visibleFrame;
    NSRect item = [button.window convertRectToScreen:[button convertRect:button.bounds toView:nil]];
    NSRect frame = panel.frame;
    CGFloat center = NSIsEmptyRect(item) ? NSMaxX(area) : NSMidX(item);
    frame.origin.x = MAX(NSMinX(area) + 3, MIN(center - frame.size.width / 2, NSMaxX(area) - frame.size.width - 3));
    frame.origin.y = MAX(NSMinY(area), NSMaxY(area) - frame.size.height - 2);
    [panel setFrameOrigin:frame.origin];
    if (NSIsEmptyRect(item)) return 0;
    return (int)round(center - frame.origin.x);
}
