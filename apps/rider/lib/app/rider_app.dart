import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:zopiq_ui/zopiq_ui.dart';

import 'package:zopiq_rider/app/providers/consent_recorder.dart';
import 'package:zopiq_rider/app/router.dart';

/// The delivery-partner app.
///
/// Same design system as the other two, deliberately. What is not shared is the
/// information architecture: the customer app is a shop, the vendor app is a
/// worklist, and this is a single instruction — collect this, take it there.
class RiderApp extends ConsumerWidget {
  const RiderApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Watched, not read: a Provider nobody watches is never created, so its
    // `ref.listen` on the auth state would never be registered and the
    // acceptance would never be written. Here because this widget outlives
    // every route — the sign-in screen is gone by the time the sign-in it is
    // recording completes on the OTP screen.
    ref.watch(consentRecorderProvider);

    return MaterialApp.router(
      // Was 'Zopiqnow Partner' — the vendor app's title, copied along with the
      // rest of this file. It is what Android shows in the task switcher, and a
      // rider holding both apps saw two identically named cards.
      title: 'Zopiq Rider',
      debugShowCheckedModeBanner: false,
      theme: ZopiqTheme.light,
      darkTheme: ZopiqTheme.dark,
      // Pinned for the reason the vendor app pins it: `ThemeMode.system` would
      // hand a rider on a dark-mode phone a theme this app has never been
      // reviewed in, outdoors, one-handed.
      themeMode: ThemeMode.light,
      routerConfig: ref.watch(routerProvider),
      // Above every routed screen and every sheet they push. A rider reads the
      // job card one-handed, outdoors, at a glance — an overflow stripe across
      // the pickup address is the worst case this clamp exists to prevent. See
      // [ZopiqTextScale.wrap].
      builder: (BuildContext context, Widget? child) => ZopiqTextScale.wrap(
        context,
        child ?? const SizedBox.shrink(),
      ),
    );
  }
}
