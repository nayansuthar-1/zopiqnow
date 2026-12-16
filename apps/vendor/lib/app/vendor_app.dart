import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:zopiq_ui/zopiq_ui.dart';

import 'package:zopiq_vendor/app/providers/consent_recorder.dart';
import 'package:zopiq_vendor/app/router.dart';

/// The partner app.
///
/// Same design system as the customer app, deliberately: a vendor who has seen
/// the app their customers use should recognise this as the same company. What
/// is *not* shared is the information architecture — the customer app is a shop
/// and this is a worklist.
class VendorApp extends ConsumerWidget {
  const VendorApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Watched, not read: a Provider nobody watches is never created, so its
    // `ref.listen` on the auth state would never be registered and the
    // acceptance would never be written. Here because this widget outlives
    // every route — the sign-in screen is gone by the time the sign-in it is
    // recording completes on the OTP screen.
    ref.watch(consentRecorderProvider);

    return MaterialApp.router(
      title: 'Zopiq Partner',
      debugShowCheckedModeBanner: false,
      theme: ZopiqTheme.light,
      darkTheme: ZopiqTheme.dark,
      // Pinned, and the pin is the point. Omitting `themeMode` defaults it to
      // `ThemeMode.system`, so a counter tablet set to dark — which many are,
      // for the screen — would render a dark theme nobody has designed a queue
      // screen against or looked at on a real device. `darkTheme` stays declared
      // so the work has somewhere to land; until it is done, light is what this
      // app has actually been built and tested in.
      themeMode: ThemeMode.light,
      routerConfig: ref.watch(routerProvider),
      // Above every routed screen and every sheet they push — the queue's
      // tickets are the densest layout in the three apps and the first thing
      // an unclamped OS font size breaks. See [ZopiqTextScale.wrap].
      builder: (BuildContext context, Widget? child) => ZopiqTextScale.wrap(
        context,
        child ?? const SizedBox.shrink(),
      ),
    );
  }
}
