import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:zopiq_ui/zopiq_ui.dart';

import 'package:zopiqnow/app/providers/bottom_nav_provider.dart';
import 'package:zopiqnow/app/router.dart';
import 'package:zopiqnow/features/cart/presentation/providers/cart_providers.dart';
import 'package:zopiqnow/features/home/presentation/providers/home_providers.dart';
import 'package:zopiqnow/features/checkout/domain/entities/customer_order.dart';
import 'package:zopiqnow/features/checkout/presentation/providers/orders_providers.dart';
import 'package:zopiqnow/features/location/presentation/pages/location_gate_page.dart';
import 'package:zopiqnow/features/location/presentation/widgets/location_off_sheet.dart';
import 'package:zopiqnow/features/location/presentation/widgets/location_prompt.dart';

/// The persistent bottom-navigation shell.
///
/// Backed by `StatefulShellRoute.indexedStack`, so each tab keeps its own
/// navigation stack *and* its scroll position: leaving Home half-scrolled and
/// coming back lands exactly where you left.
///
/// Only the tabs that exist are here. Account arrives with the feature behind it
/// (DEVELOPMENT_PLAN step 5) as one more [StatefulShellBranch]. A tab that
/// navigates to nothing reads as broken.
class AppShell extends ConsumerStatefulWidget {
  const AppShell({required this.navigationShell, super.key});

  final StatefulNavigationShell navigationShell;

  /// The Cart branch's index. It sits after the left-pill tabs (Delivery,
  /// Gifts, Collection), and is reached from the separate Cart pill rather than
  /// the pill row.
  ///
  /// Was 4 while Dining and Grocery held branches 1 and 2 — both were
  /// `ComingSoonPage` and both are gone. Then 2, until Collection took that
  /// index. This constant, [_ShellNavBar._tabs] and the branch list in
  /// `router.dart` are the three places that have to agree; adding or removing a
  /// tab means editing all three.
  static const int cartBranchIndex = 3;

  /// How much of the bottom of the body the pills float over.
  ///
  /// `extendBody` is on, so a branch's body runs the full height of the screen
  /// and `MediaQuery.paddingOf(context).bottom` says *nothing* about the bar —
  /// which means a screen whose last control lands in this band gets it covered,
  /// with nothing to scroll to bring it back. Anything that pins content to the
  /// bottom of a tab has to reserve this for itself.
  ///
  /// The three parts of [_ShellNavBar]'s own padding: 16 above the pill, the
  /// pill, and the gap it leaves beneath.
  static double navBarOverlay(BuildContext context) =>
      16.0 +
      _ShellNavBar._pillHeight +
      _ShellNavBar._bottomGap(MediaQuery.paddingOf(context).bottom);

  @override
  ConsumerState<AppShell> createState() => _AppShellState();
}

class _AppShellState extends ConsumerState<AppShell> {
  StatefulNavigationShell get navigationShell => widget.navigationShell;

  @override
  void initState() {
    super.initState();
    // After the first frame: this runs while the shell is being built, and a
    // modal route pushed from inside a build is a crash.
    WidgetsBinding.instance.addPostFrameCallback((_) => _offerLocation());
  }

  /// The location sheet, once per launch, when there is no location to be had.
  ///
  /// Skipped when the startup gate already ran this session
  /// ([locationGateProvider]). The gate only appears when no address is
  /// selected, and it asks the same question with the same buttons — following
  /// it with this sheet would be the app asking twice in a row and accepting
  /// "no" neither time. What is left is exactly the case in the design: somebody
  /// with a saved address who never granted the permission.
  Future<void> _offerLocation() async {
    if (!mounted) return;
    if (ref.read(locationSheetShownProvider)) return;
    if (ref.read(locationGateProvider)) return;

    if (!await isLocationOff(ref)) return;
    if (!mounted) return;

    ref.read(locationSheetShownProvider.notifier).state = true;
    await showLocationOffSheet(context, ref);
  }

  /// System Back, on the tab that is showing.
  ///
  /// Three steps before the app closes, each of which undoes the last thing the
  /// user did rather than the whole session:
  ///
  ///   1. Not on Delivery → go to Delivery. A tab switch is navigation, and Back
  ///      should undo it. Leaving from Gifts used to close the app outright.
  ///   2. On Delivery, scrolled → return the feed to the top.
  ///   3. At the top of Delivery → leave.
  ///
  /// This also settles *whether Flutter hears Back at all*. `PopScope` with
  /// `canPop: false` makes the framework tell the engine it handles Back, which
  /// registers the `OnBackInvokedCallback` the manifest opted into. Without a
  /// declared interest, a shell route with nothing above it to pop lets Android
  /// finish the activity — which is the app closing from the one screen that
  /// should be hardest to leave by accident.
  void _onBack() {
    if (navigationShell.currentIndex != 0) {
      navigationShell.goBranch(0);
      return;
    }

    final ScrollController scroll = ref.read(homeScrollControllerProvider);
    if (scroll.hasClients && scroll.offset > 0) {
      scroll.animateTo(
        0,
        duration: ZopiqDurations.slow,
        curve: ZopiqCurves.emphasized,
      );
      return;
    }

    SystemNavigator.pop();
  }

  @override
  Widget build(BuildContext context) {
    // The cart carries its own bottom bar — the total and "Proceed to
    // checkout" — so the pills are not drawn over it, and (because
    // `extendBody` hands their height to the body as padding) do not reserve
    // space under it either. That reserved band was the ~115pt of empty screen
    // below the checkout button whenever the pills happened to be in their
    // hidden state, which is how they arrive here from a scrolled Home.
    final bool onCart =
        navigationShell.currentIndex == AppShell.cartBranchIndex;

    // **The same reasoning, extended to the two routes it was never applied
    // to.**
    //
    // Almost every detail screen in this app is a *top-level* route: pushing
    // `/restaurant/:id`, `/orders`, `/account` replaces the shell outright, so
    // the pills are simply not there. The gift shop and gift item pages are the
    // only two that are nested *inside* a branch (`gifts/shop/:id`,
    // `gifts/item/:id`), and they both carry their own docked bottom bar —
    // `GiftBagBar` on the shop, and "Add to bag" on the item.
    //
    // So the pills were being painted over them. On the item page that is the
    // primary call to action of the whole gift flow, covered on arrival, with
    // the pills only moving if the customer happened to scroll far enough to
    // hide them. It went unnoticed because these are the only two screens in
    // the app where a shell tab and a pushed screen share the bottom of the
    // display.
    final bool onNestedGiftRoute =
        GoRouterState.of(context).uri.path.startsWith('/gifts/');

    final bool hasOwnBottomBar = onCart || onNestedGiftRoute;

    return PopScope(
      // Never pops on its own — there is nothing under the shell to pop *to*,
      // so a real pop is the app closing. `_onBack` decides when that is what
      // was meant.
      canPop: false,
      onPopInvokedWithResult: (bool didPop, Object? result) {
        if (didPop) return;
        _onBack();
      },
      child: Scaffold(
        extendBody: true,
        body: navigationShell,
        bottomNavigationBar: hasOwnBottomBar
            ? null
            : _ShellNavBar(navigationShell: navigationShell),
      ),
    );
  }
}

/// A tappable pill that actually responds to the tap.
///
/// The cart pill was a `GestureDetector` around a painted `Container`: it
/// navigated, and it gave nothing back in the moment — no ripple, no
/// highlight, nothing. On the single most-pressed control in the app that is a
/// tap which reads as a tap that missed, and the cure for a tap that reads as
/// missed is pressing it again.
///
/// **The colour is the `Material`'s and the shadow is not.** Ink paints on the
/// nearest `Material` *ancestor*, so for a splash to be visible the Material
/// has to be the thing painting the background — but an elevated `Material`
/// draws a shadow of its own shape, and under Material 3 tints its own colour
/// by that elevation. So the Material is given the colour at **elevation 0**,
/// where it does neither, and the original `BoxShadow` is painted by a
/// `DecoratedBox` wrapped around it. Pixel for pixel what the `Container` drew.
///
/// The first attempt put a transparent `Material` *over* the child in a
/// `Stack`. That paints correctly and is wrong anyway: the `InkWell` ends up a
/// **sibling** of the label rather than an ancestor of it, so nothing — a test,
/// a semantics walk, `find.widgetWithText` — can tell which control the word
/// "Cart" belongs to. A tap target that cannot be found from its own label is
/// not a tap target, it is a coincidence of geometry.
class _InkPill extends StatelessWidget {
  const _InkPill({
    required this.onTap,
    required this.color,
    required this.child,
  });

  final VoidCallback onTap;

  /// The pill's background, painted by the `Material` so the ink lands on it.
  final Color color;

  final Widget child;

  /// Matches the pill's own left-rounded shape, so the splash is clipped to the
  /// control instead of squaring off its corners mid-press.
  static const BorderRadius _shape = BorderRadius.only(
    topLeft: Radius.circular(32),
    bottomLeft: Radius.circular(32),
  );

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        borderRadius: _shape,
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: Color(0x1A000000),
            blurRadius: 12,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Material(
        color: color,
        borderRadius: _shape,
        elevation: 0,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          // White, because the pill is brand-deep orange and the theme's own
          // splash is a tint of that same orange — invisible on it.
          splashColor: Colors.white.withValues(alpha: 0.18),
          highlightColor: Colors.white.withValues(alpha: 0.08),
          // The height is the pill's, not the caller's: both pills in this bar
          // have to be the same height or the row reads as two controls that
          // came from different designs, and the hide animation measures its
          // offset against this exact number.
          child: SizedBox(height: _ShellNavBar._pillHeight, child: child),
        ),
      ),
    );
  }
}

/// One tab of the left pill: what it is called, how it is drawn, and the colour
/// it takes when it is the one showing.
class _NavTab {
  const _NavTab({
    required this.title,
    required this.icon,
    required this.activeIcon,
    required this.colour,
  });

  final String title;
  final IconData icon;

  /// The filled twin of [icon]. The swap is most of what says "selected" now
  /// that nothing is painted behind it.
  final IconData activeIcon;

  /// Selected colour. Unselected is always the muted text colour, so an
  /// unselected row reads as one row rather than as three competing ones.
  final Color colour;
}

class _ShellNavBar extends ConsumerWidget {
  const _ShellNavBar({required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  /// The height of both pills. Named because the hide animation measures itself
  /// against it: [AnimatedSlide]'s offset is a multiple of the child's own size,
  /// not a distance in pixels.
  static const double _pillHeight = 57.0;

  /// The tabs sharing the left pill, in branch order.
  ///
  /// **Each carries its own selected colour**, which is the point: a storefront
  /// tab, a gift shop and a saved list are three different errands, and the app
  /// says so with colour rather than by moving one orange block around. The old
  /// bar painted a brand-tinted rounded rectangle behind whichever tab was
  /// selected — a filled slab under a 57pt pill, which crowded the icon it was
  /// meant to be highlighting and made every tab look like Delivery. Now nothing
  /// is filled: the icon and its label take the colour and the background stays
  /// the pill's own.
  ///
  /// The list is the single source of the tab count, so adding a tab here and a
  /// branch in `router.dart` is the whole change — there is no separate `4`
  /// waiting to disagree with it.
  static const List<_NavTab> _tabs = <_NavTab>[
    _NavTab(
      title: 'Delivery',
      icon: Icons.delivery_dining_outlined,
      activeIcon: Icons.delivery_dining,
      colour: Color(0xFFFC8019),
    ),
    _NavTab(
      title: 'Gifts',
      icon: Icons.card_giftcard_outlined,
      activeIcon: Icons.card_giftcard,
      colour: Color(0xFF0C831F),
    ),
    _NavTab(
      title: 'Collection',
      icon: Icons.favorite_border_rounded,
      activeIcon: Icons.favorite_rounded,
      colour: Color(0xFFE8467C),
    ),
  ];

  /// The gap under the pills when the bar is showing.
  ///
  /// Android draws its system bar outside the Flutter view, so `padding.bottom`
  /// is 0 there and this is the whole margin — the value the design was tuned
  /// against. iOS always reserves 34 for the home indicator, and a `SafeArea`
  /// *plus* that margin used to stack into a 57pt gap that left the bar
  /// stranded mid-screen with cards showing underneath it. Taking the larger of
  /// the two keeps Android exactly as it was and clears the home indicator by a
  /// deliberate 8 rather than by accident.
  static double _bottomGap(double systemInset) =>
      systemInset + 8.0 > 23.0 ? systemInset + 8.0 : 23.0;

  void _onTap(WidgetRef ref, int index) {
    if (!ref.read(bottomNavVisibilityProvider)) {
      ref.read(bottomNavVisibilityProvider.notifier).state = true;
    }
    navigationShell.goBranch(
      index,
      initialLocation: index == navigationShell.currentIndex,
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final int itemCount = ref.watch(cartProvider.select((c) => c.itemCount));
    final bool isVisible = ref.watch(bottomNavVisibilityProvider);
    final ZopiqColors zc = context.zc;

    // An empty cart with an order already on its way: the pill has nothing to
    // offer as a cart and exactly one thing to offer as a shortcut. Both
    // conditions matter — a cart with items in it is a thing the customer is
    // part-way through, and burying it under a shortcut to something else would
    // lose work they have done.
    final CustomerOrder? liveOrder = itemCount == 0
        ? ref.watch(liveOrderProvider)
        : null;

    // The pill tabs are indices 0–2; Cart is the one after them, and while it is
    // the live branch no tab reads as selected — which is correct, because the
    // Cart pill beside them is the thing that is showing. The old fallback index
    // existed only to park the sliding indicator somewhere, and the indicator is
    // gone.
    final int currentIndex = navigationShell.currentIndex;

    final bool isDark = Theme.of(context).brightness == Brightness.dark;
    final Color glowColor = isDark ? Colors.black : Colors.white;

    final double bottomGap = _bottomGap(MediaQuery.paddingOf(context).bottom);
    // Far enough to clear the pill, the gap beneath it, and the shadow's blur,
    // which reaches past the pill's own box and would otherwise leave a soft
    // grey line resting on the bottom edge. The old constant 1.5 was 85pt
    // against the 114 it had to travel, which is why the bar stopped half-drawn
    // along the bottom of the screen instead of leaving it.
    final Offset hidden = Offset(
      0,
      (_pillHeight + bottomGap + 12.0) / _pillHeight,
    );

    return Stack(
      children: [
        // Glow Background sliding down
        Positioned(
          bottom: 0, left: 0, right: 0,
          height: 32.0, // Reduced glow height to match new bottom gap
          child: AnimatedSlide(
            duration: ZopiqDurations.slow,
            curve: ZopiqCurves.standard,
            offset: isVisible ? Offset.zero : const Offset(0, 1.5),
            child: Container(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.bottomCenter,
                  end: Alignment.topCenter,
                  colors: <Color>[
                    glowColor,
                    glowColor.withValues(alpha: 0.0),
                  ],
                ),
              ),
            ),
          ),
        ),
        // Foreground Pills
        SafeArea(
          // The bottom inset is spent by `bottomGap` instead, so that the pill
          // clears the home indicator once rather than twice. Horizontal insets
          // still apply, for a notch in landscape.
          top: false,
          bottom: false,
          child: Padding(
            padding: EdgeInsets.fromLTRB(
              ZopiqSpacing.md,
              16.0,
              0, // No right padding, stick to edge
              bottomGap,
            ),
            child: Row(
              children: [
                Expanded(
                  child: AnimatedSlide(
                    duration: ZopiqDurations.slow,
                    curve: ZopiqCurves.standard,
                    offset: isVisible ? Offset.zero : hidden, // Slide clear of the bottom edge
                    // The `Container` keeps its exact `BoxDecoration`, and a
                    // *transparent* `Material` goes inside it.
                    //
                    // The tabs are `InkWell`s now, and ink paints on the
                    // nearest `Material` **ancestor** — which was the
                    // Scaffold's, underneath this pill's opaque white. Every
                    // ripple was drawn and then hidden by the thing that was
                    // tapped.
                    //
                    // Swapping the whole `Container` for a `Material` with
                    // `elevation` is the tidier-looking fix and the wrong one:
                    // Material's elevation shadow is not the same shape as a
                    // 12px-blur `BoxShadow` at 10% black, and under Material 3
                    // an elevated `Material` also tints its own colour, so the
                    // white pill would not have stayed white. A transparent
                    // Material *inside* the decoration paints its ink above the
                    // background and changes not one pixel of it.
                    child: Container(
                      height: _pillHeight,
                      decoration: BoxDecoration(
                        color: isDark ? Colors.black : Colors.white,
                        borderRadius: BorderRadius.circular(32),
                        boxShadow: const <BoxShadow>[
                          BoxShadow(
                            color: Color(0x1A000000),
                            blurRadius: 12,
                            offset: Offset(0, 4),
                          ),
                        ],
                      ),
                      // The splash is clipped to the pill rather than to its
                      // square box, so one at either end of the row does not
                      // fill in the rounded corner it started under.
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(32),
                        child: Material(
                          type: MaterialType.transparency,
                          child: LayoutBuilder(
                            builder:
                                (
                                  BuildContext context,
                                  BoxConstraints constraints,
                                ) {
                                  final double tabWidth =
                                      constraints.maxWidth / _tabs.length;
                                  // No Stack and no indicator any more — the
                                  // row is the whole bar. `currentIndex` still
                                  // decides which tab reads as selected while
                                  // Cart is the live branch.
                                  return Row(
                                    children: <Widget>[
                                      for (int i = 0; i < _tabs.length; i++)
                                        _buildNavItem(
                                          context: context,
                                          ref: ref,
                                          index: i,
                                          tab: _tabs[i],
                                          width: tabWidth,
                                          isSelected: currentIndex == i,
                                          zc: zc,
                                        ),
                                    ],
                                  );
                                },
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: ZopiqSpacing.sm),
                // Cart Pill
                AnimatedSlide(
                  duration: ZopiqDurations.slow,
                  curve: ZopiqCurves.standard,
                  offset: isVisible ? Offset.zero : const Offset(1.5, 0), // Slide right
                  // `Semantics` because the pill carries two different errands
                  // behind one control and a screen reader could tell neither:
                  // the badge is a bare numeral and "Cart"/"My Order" is the
                  // only other word in it. The label says the count out loud.
                  child: Semantics(
                    container: true,
                    button: true,
                    label: liveOrder == null
                        ? (itemCount == 0
                              ? 'Cart, empty'
                              : 'Cart, $itemCount '
                                    '${itemCount == 1 ? 'item' : 'items'}')
                        : 'Track my order',
                    excludeSemantics: true,
                    child: _InkPill(
                      // Pushed, not a branch switch: the order lives on the
                      // Orders stack rather than in a tab of its own, and a
                      // shortcut that swapped branches would strand the
                      // customer in a tab they never chose when they hit back.
                      onTap: liveOrder == null
                          ? () => _onTap(ref, AppShell.cartBranchIndex)
                          : () => context.pushNamed(
                              Routes.orderDetail,
                              pathParameters: <String, String>{
                                'id': liveOrder.id,
                              },
                            ),
                      // The colour belongs to the pill's `Material` now, not to
                      // a decoration here — that is what puts the ink above it.
                      color: zc.primaryDeep,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: ZopiqSpacing.lg,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            if (itemCount > 0) ...<Widget>[
                              Container(
                                padding: const EdgeInsets.all(6),
                                decoration: const BoxDecoration(
                                  color: Colors.white,
                                  shape: BoxShape.circle,
                                ),
                                child: Text(
                                  '$itemCount',
                                  style: Theme.of(context).textTheme.labelSmall
                                      ?.copyWith(
                                        color: zc.primaryDeep,
                                        fontWeight: FontWeight.bold,
                                      ),
                                ),
                              ),
                              const SizedBox(width: ZopiqSpacing.sm),
                            ],
                            Text(
                              liveOrder == null ? 'Cart' : 'My Order',
                              style: Theme.of(context).textTheme.titleMedium
                                  ?.copyWith(
                                    color: Colors.white,
                                    fontWeight: FontWeight.bold,
                                  ),
                            ),
                            const SizedBox(width: ZopiqSpacing.xs),
                            Icon(
                              liveOrder == null
                                  ? Icons.shopping_cart_outlined
                                  : Icons.receipt_long_outlined,
                              color: Colors.white,
                              size: 20,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildNavItem({
    required BuildContext context,
    required WidgetRef ref,
    required int index,
    required _NavTab tab,
    required double width,
    required bool isSelected,
    required ZopiqColors zc,
  }) {
    // The tab's own colour when selected, the shared muted one when not. Nothing
    // is drawn behind either state.
    final Color colour = isSelected ? tab.colour : zc.textMuted;

    // An `InkWell`, not the `GestureDetector` this was: the primary navigation
    // of the app was the one set of controls with no touch feedback at all. A
    // tap that changes a whole branch and gives nothing back in the moment
    // reads as a tap that missed, which is why people press it twice.
    //
    // And wrapped in `Semantics` with `button` and `selected`, because
    // `GestureDetector` publishes neither. TalkBack read these as three loose
    // words — "Delivery", "Gifts", "Collection" — with no way to tell they were
    // tappable or which one was showing.
    return Semantics(
      container: true,
      button: true,
      selected: isSelected,
      label: tab.title,
      // No `borderRadius` of its own: the splash fills the tab's full width and
      // the pill's `Clip.antiAlias` rounds whichever end of the row it reaches.
      // A radius here would have drawn a stadium inside each third of the bar.
      child: InkWell(
        onTap: () => _onTap(ref, index),
        child: SizedBox(
          width: width,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              // The colour crossfades rather than snapping, which is the only
              // animation left in the row now that the sliding block is gone.
              // `base` (200ms) is short enough to feel like a tap response
              // instead of a transition.
              AnimatedSwitcher(
                duration: ZopiqDurations.base,
                child: Icon(
                  isSelected ? tab.activeIcon : tab.icon,
                  // Keyed so the switcher sees the filled and outlined icons as
                  // different children; without it the swap is silent and the
                  // crossfade never runs.
                  key: ValueKey<bool>(isSelected),
                  color: colour,
                  size: 24,
                ),
              ),
              const SizedBox(height: 2),
              // Excluded from semantics: the `Semantics` wrapper above already
              // publishes this title as the control's label, and leaving the
              // `Text` visible to the tree made TalkBack say it twice.
              ExcludeSemantics(
                child: Text(
                  tab.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: colour,
                    fontWeight: isSelected
                        ? FontWeight.w700
                        : FontWeight.w500,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
