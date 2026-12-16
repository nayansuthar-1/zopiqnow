import 'package:flutter/material.dart';

import 'package:zopiq_ui/src/theme/zopiq_colors.dart';
import 'package:zopiq_ui/src/tokens/zopiq_durations.dart';
import 'package:zopiq_ui/src/tokens/zopiq_radii.dart';

/// Animated skeleton loader (Rule 2.5 — every list has shimmer loaders).
///
/// Wrap any layout of [ZopiqSkeletonBox]es in a [ZopiqShimmer]; the sweep is
/// applied to all descendants at once via a shader mask (one animation, cheap
/// on mid-range hardware — Rule 1.4).
class ZopiqShimmer extends StatefulWidget {
  const ZopiqShimmer({required this.child, this.enabled = true, super.key});

  final Widget child;
  final bool enabled;

  @override
  State<ZopiqShimmer> createState() => _ZopiqShimmerState();
}

class _ZopiqShimmerState extends State<ZopiqShimmer>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: ZopiqDurations.shimmer,
  );

  /// Whether the OS has asked us not to animate.
  ///
  /// Read in `didChangeDependencies` rather than `initState`, because
  /// `MediaQuery` is not available in the latter — and re-read on every change,
  /// so toggling the setting while a screen is loading takes effect without a
  /// restart.
  bool _reduceMotion = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reduceMotion = MediaQuery.disableAnimationsOf(context);
    if (_reduceMotion) {
      _controller.stop();
    } else if (!_controller.isAnimating) {
      _controller.repeat();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.enabled) return widget.child;

    // **The sweep stops under reduce-motion; the skeleton stays.**
    //
    // Every other animation in this design system already honours the setting
    // — `ZopiqReveal` returns its child, `ZopiqAnimatedAmount` snaps to the
    // figure. The shimmer was the one that did not, and it is the *only* one
    // that `repeat()`s: a user who asked the system to stop animations got a
    // gradient sweeping across the screen for as long as the load took,
    // forever if it never finished.
    //
    // What is left is the thing the shimmer was decorating: grey blocks in the
    // shape of the content, which is still the whole message — something is
    // coming and here is where it will be.
    if (_reduceMotion) return widget.child;

    final ZopiqColors zc = context.zc;

    return AnimatedBuilder(
      animation: _controller,
      builder: (BuildContext context, Widget? child) {
        return ShaderMask(
          blendMode: BlendMode.srcATop,
          shaderCallback: (Rect bounds) {
            final double t = _controller.value;
            return LinearGradient(
              begin: Alignment(-1 - 2 * t, 0),
              end: Alignment(1 - 2 * t, 0),
              colors: <Color>[
                zc.shimmerBase,
                zc.shimmerHighlight,
                zc.shimmerBase,
              ],
              stops: const <double>[0.35, 0.5, 0.65],
            ).createShader(bounds);
          },
          child: child,
        );
      },
      child: widget.child,
    );
  }
}

/// A single grey placeholder block for use inside a [ZopiqShimmer].
class ZopiqSkeletonBox extends StatelessWidget {
  const ZopiqSkeletonBox({
    this.width,
    this.height = 16,
    this.borderRadius = ZopiqRadii.rSm,
    super.key,
  });

  final double? width;
  final double height;
  final BorderRadius borderRadius;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: context.zc.shimmerBase,
        borderRadius: borderRadius,
      ),
    );
  }
}
