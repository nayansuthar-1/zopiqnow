import 'package:flutter/material.dart';

/// The ceiling this design system's layouts hold up under, and the floor below
/// which they stop being legible.
///
/// Android's Settings → Display → Font size runs to 1.3×, and Display size
/// multiplies on top of it; accessibility presets on several OEM skins reach
/// past 2×. Nothing here was drawn against those numbers. A 57pt nav pill with
/// an icon and a label in it, a rating badge sized to four glyphs, a bill row
/// with a label on one side and a figure on the other — each of them overflows
/// somewhere between 1.3 and 2, and an overflow is not a degraded layout, it is
/// a black-and-yellow stripe across a shipping app.
///
/// So the scale is clamped rather than left to the OS. 1.2 is the number: it is
/// comfortably more than the 1.15 the densest screens (the vendor queue, the
/// rider job card) survive untouched, it is a real improvement for anyone who
/// turned the font up, and it is below the point where the fixed-height
/// chrome gives out.
///
/// **This is a cap, not a refusal.** Everything from 1.0 to 1.2 is passed
/// through exactly as the user asked for it; only the part above 1.2 is
/// declined. The floor exists for the opposite reason — a phone set *below* 1.0
/// shrinks 11pt labels into unreadability and gains nothing, since no layout
/// here is short of room.
///
/// The honest cost: a user who needs 2× text does not get it, and gets a
/// slightly larger app instead. Raising the ceiling is a layout job, not a
/// constant change — the fixed heights have to go first.
abstract final class ZopiqTextScale {
  /// The most this design system will scale text by.
  static const double max = 1.2;

  /// The least. Below this, labels stop being readable and nothing is gained.
  static const double min = 1.0;

  /// Wraps [child] in a [MediaQuery] whose text scale is clamped to
  /// [min]–[max].
  ///
  /// Goes in `MaterialApp`'s `builder`, which is the one place that is inside
  /// the app and above every routed screen. Wrapping `MaterialApp` from the
  /// outside would put it above the Navigator, where modal routes — sheets,
  /// dialogs, the OTP screen — build against the *unclamped* MediaQuery and
  /// overflow anyway, which is exactly the set of screens that can least afford
  /// it.
  static Widget wrap(BuildContext context, Widget child) {
    final MediaQueryData data = MediaQuery.of(context);
    return MediaQuery(
      data: data.copyWith(
        textScaler: data.textScaler.clamp(
          minScaleFactor: min,
          maxScaleFactor: max,
        ),
      ),
      child: child,
    );
  }
}
