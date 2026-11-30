import 'package:flutter/material.dart';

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
                  color: Brand.gold.withValues(alpha: 0.15),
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

void showError(BuildContext context, Object e) {
  if (e is UnauthorizedException) return; // Already sent back to sign-in.
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(
    content: Text(errorText(e)),
    backgroundColor: Brand.red,
  ));
}

class ErrorBox extends StatelessWidget {
  const ErrorBox(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Brand.red.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: Brand.red.withValues(alpha: 0.4)),
        ),
        child: Text(text, style: const TextStyle(color: Brand.red)),
      );
}
