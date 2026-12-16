import 'package:flutter/material.dart';
import 'package:zopiq_ui/zopiq_ui.dart';

/// Uppercase-ish section title used above each Home rail, matching the
/// "What's on your mind?" / "Top restaurant chains" headings.
class SectionHeader extends StatelessWidget {
  const SectionHeader({required this.title, super.key});

  final String title;

  @override
  Widget build(BuildContext context) {
    return Padding(
      // Tighter above than below: the heading belongs to the rail underneath it,
      // and an equal gap on both sides left it floating between two sections
      // rather than introducing one.
      padding: const EdgeInsets.fromLTRB(
        ZopiqSpacing.pageGutter,
        ZopiqSpacing.sm,
        ZopiqSpacing.pageGutter,
        ZopiqSpacing.md,
      ),
      child: Text(
        title.toUpperCase(),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: Theme.of(context).textTheme.labelMedium?.copyWith(
              color: Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.5),
              fontWeight: FontWeight.bold,
              letterSpacing: 1.1,
            ),
      ),
    );
  }
}

/// Full-bleed hairline used to separate Home sections, as Swiggy does between
/// the category rail and the restaurant list.
class SectionDivider extends StatelessWidget {
  const SectionDivider({super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: ZopiqSpacing.lg),
      child: Divider(color: context.zc.divider, thickness: 6, height: 6),
    );
  }
}
