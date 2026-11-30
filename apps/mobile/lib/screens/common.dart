import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';

/// Shows "Waking up the server…" while a request is slow.
class WakingBanner extends StatelessWidget {
  const WakingBanner({super.key});

  @override
  Widget build(BuildContext context) => StreamBuilder<bool>(
        stream: api.waking.stream,
        initialData: false,
        builder: (context, snap) => snap.data == true
            ? Semantics(
                liveRegion: true,
                child: Container(
                  width: double.infinity,
                  color: Brand.lavender,
                  padding: const EdgeInsets.all(10),
                  child: const Row(children: [
                    SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2)),
                    SizedBox(width: 10),
                    Expanded(
                        child: Text('Waking up the server… this can take up to a minute.')),
                  ]),
                ),
              )
            : const SizedBox.shrink(),
      );
}

String errorText(Object e) => e is ApiException ? e.message : 'Something went wrong.';

class ErrorBox extends StatelessWidget {
  const ErrorBox(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Semantics(
        liveRegion: true,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: Brand.red.withValues(alpha: 0.08),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: Brand.red.withValues(alpha: 0.4)),
          ),
          child: Text(text, style: const TextStyle(color: Brand.red)),
        ),
      );
}

/// The WhiteBank logomark. [white] tints it for black backgrounds.
class Logomark extends StatelessWidget {
  const Logomark({super.key, this.width = 48, this.white = false});
  final double width;
  final bool white;
  @override
  Widget build(BuildContext context) => Image.asset(
        'assets/logo82.png',
        width: width,
        color: white ? Colors.white : null,
        colorBlendMode: white ? BlendMode.srcIn : null,
        semanticLabel: 'WhiteBank',
      );
}

/// Circular dark-grey arrow button used in the black top bar.
class CircleBarButton extends StatelessWidget {
  const CircleBarButton(
      {super.key, required this.icon, required this.label, required this.onPressed});
  final IconData icon;
  final String label;
  final VoidCallback onPressed;
  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: label,
        onPressed: onPressed,
        icon: Icon(icon, color: Colors.white, size: 22),
        style: IconButton.styleFrom(
          backgroundColor: Brand.backButton,
          fixedSize: const Size(40, 40),
          minimumSize: const Size(40, 40),
          tapTargetSize: MaterialTapTargetSize.padded,
        ),
      );
}

/// Black top bar with a circular back (or close) button and a centred title.
PreferredSizeWidget wbAppBar(BuildContext context, String title,
    {bool close = false, VoidCallback? onLeading, bool showLeading = true}) =>
    AppBar(
      systemOverlayStyle: SystemUiOverlayStyle.light,
      automaticallyImplyLeading: false,
      leadingWidth: 64,
      leading: showLeading
          ? Center(
              child: CircleBarButton(
                icon: close ? Icons.close : Icons.arrow_back,
                label: close ? 'Close' : 'Back',
                onPressed: onLeading ?? () => Navigator.of(context).maybePop(),
              ),
            )
          : null,
      title: Text(title),
    );

/// Lavender page with the soft wave background from the design.
class WavePage extends StatelessWidget {
  const WavePage({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Stack(children: [
        Positioned.fill(
          child: Image.asset('assets/bg.png', fit: BoxFit.cover, excludeFromSemantics: true),
        ),
        Positioned.fill(child: child),
      ]);
}

/// Dark, fully rounded primary pill.
class PrimaryPill extends StatelessWidget {
  const PrimaryPill({super.key, required this.label, this.onPressed, this.busy = false});
  final String label;
  final VoidCallback? onPressed;
  final bool busy;
  @override
  Widget build(BuildContext context) => FilledButton(
        style: FilledButton.styleFrom(
          backgroundColor: Brand.ink,
          foregroundColor: Colors.white,
          disabledBackgroundColor: Brand.ink.withValues(alpha: 0.35),
          disabledForegroundColor: Colors.white70,
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        ),
        onPressed: busy ? null : onPressed,
        child: busy
            ? const SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
            : Text(label, textAlign: TextAlign.center),
      );
}

/// Lavender secondary pill with dark text.
class SecondaryPill extends StatelessWidget {
  const SecondaryPill({super.key, required this.label, this.onPressed});
  final String label;
  final VoidCallback? onPressed;
  @override
  Widget build(BuildContext context) => FilledButton(
        style: FilledButton.styleFrom(
          backgroundColor: Brand.lavender,
          foregroundColor: Brand.inkDark,
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        ),
        onPressed: onPressed,
        child: Text(label, textAlign: TextAlign.center),
      );
}

/// Small dark pill used in card headers ("See All").
class SmallPill extends StatelessWidget {
  const SmallPill({super.key, required this.label, required this.onPressed});
  final String label;
  final VoidCallback onPressed;
  @override
  Widget build(BuildContext context) => FilledButton(
        style: FilledButton.styleFrom(
          backgroundColor: Brand.ink,
          foregroundColor: Colors.white,
          minimumSize: const Size(48, 36),
          padding: const EdgeInsets.symmetric(horizontal: 14),
          textStyle: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500),
        ),
        onPressed: onPressed,
        child: Text(label),
      );
}

/// White rounded card with an optional bold title and trailing widget.
class WbCard extends StatelessWidget {
  const WbCard({super.key, this.title, this.trailing, required this.children});
  final String? title;
  final Widget? trailing;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (title != null) ...[
              Row(children: [
                Expanded(
                  child: Semantics(
                    header: true,
                    child: Text(title!,
                        style: const TextStyle(
                            fontWeight: FontWeight.w600,
                            fontSize: 17,
                            color: Brand.base100)),
                  ),
                ),
                ?trailing,
              ]),
              const SizedBox(height: 12),
            ],
            ...children,
          ]),
        ),
      );
}

/// Label / value row separated by thin dividers (review, receipt, details).
class KvRow extends StatelessWidget {
  const KvRow(this.k, this.v, {super.key, this.divider = true, this.trailing});
  final String k, v;
  final bool divider;
  final Widget? trailing;
  @override
  Widget build(BuildContext context) => Column(children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 14),
          child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
            Expanded(
                child: Text(k,
                    style: const TextStyle(color: Brand.label, fontSize: 14))),
            const SizedBox(width: 12),
            Flexible(
              child: Text(v,
                  textAlign: TextAlign.right,
                  style: const TextStyle(
                      color: Brand.inkDark, fontSize: 14, fontWeight: FontWeight.w600)),
            ),
            ?trailing,
          ]),
        ),
        if (divider) const Divider(),
      ]);
}
