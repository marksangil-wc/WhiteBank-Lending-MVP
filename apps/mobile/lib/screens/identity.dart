import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import 'common.dart';

/// "Identity verification" card on Review (Tencent Cloud eKYC or simulated).
class IdentityVerificationCard extends StatelessWidget {
  const IdentityVerificationCard({
    super.key,
    required this.check,
    required this.loading,
    required this.busy,
    required this.error,
    required this.onVerify,
    required this.onRefresh,
  });
  final EkycCheck? check;
  final bool loading, busy;
  final String? error;
  final VoidCallback onVerify, onRefresh;

  @override
  Widget build(BuildContext context) {
    final c = check;
    final children = <Widget>[];
    if (loading && c == null) {
      children.add(const Padding(
        padding: EdgeInsets.all(8),
        child: Center(
            child: SizedBox(
                width: 24,
                height: 24,
                child: CircularProgressIndicator(
                    strokeWidth: 2, semanticsLabel: 'Loading identity status'))),
      ));
    } else if (c != null && c.isVerified()) {
      final match = c.faceMatchText;
      children.add(Semantics(
        label: 'Identity verified${match == null ? '' : ', $match'}',
        excludeSemantics: true,
        child: Row(children: [
          const Icon(Icons.check_circle, color: Brand.green, size: 28),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Identity verified',
                  style: TextStyle(
                      color: Brand.green, fontWeight: FontWeight.w700, fontSize: 16)),
              if (match != null)
                Text(match, style: const TextStyle(fontSize: 13, color: Brand.base80)),
            ]),
          ),
        ]),
      ));
    } else if (c != null && c.pending) {
      children.addAll([
        Semantics(
          liveRegion: true,
          child: const Row(children: [
            SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(strokeWidth: 2)),
            SizedBox(width: 12),
            Expanded(child: Text('Waiting for verification to finish…')),
          ]),
        ),
        const SizedBox(height: 12),
        SecondaryPill(label: "I've finished", onPressed: busy ? null : onRefresh),
      ]);
    } else {
      final how = c == null
          ? 'ID scan and selfie'
          : c.simulated
              ? 'ID scan and selfie (simulated)'
              : 'ID scan and selfie (powered by Tencent Cloud eKYC)';
      children.addAll([
        Text('Verify your identity with a quick $how',
            style: const TextStyle(fontSize: 14, color: Brand.label)),
        if (c != null && c.failed && c.message.isNotEmpty) ...[
          const SizedBox(height: 8),
          Semantics(
            liveRegion: true,
            child: Text(c.message, style: const TextStyle(color: Brand.red)),
          ),
        ],
        const SizedBox(height: 12),
        PrimaryPill(
          label: c != null && c.failed ? 'Try again' : 'Verify my identity',
          busy: busy,
          onPressed: onVerify,
        ),
      ]);
    }
    if (error != null) children.addAll([const SizedBox(height: 12), ErrorBox(error!)]);
    return Container(
      key: const Key('identity-card'),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Brand.page,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Semantics(
          header: true,
          child: const Text('Identity verification',
              style: TextStyle(
                  fontWeight: FontWeight.w600, fontSize: 16, color: Brand.base100)),
        ),
        const SizedBox(height: 10),
        ...children,
      ]),
    );
  }
}
