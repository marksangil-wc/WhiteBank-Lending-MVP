import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import 'common.dart';
import 'detail.dart';

/// "Receipt" shown after a loan request is created.
class ReceiptScreen extends StatelessWidget {
  const ReceiptScreen({super.key, required this.created});
  final ApplicationSummary created;

  void _home(BuildContext context) => Navigator.of(context).popUntil((r) => r.isFirst);

  @override
  Widget build(BuildContext context) {
    final a = created;
    return Scaffold(
      appBar: wbAppBar(context, 'Receipt', close: true, onLeading: () => _home(context)),
      body: WavePage(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                const Center(child: Logomark(width: 56)),
                const SizedBox(height: 16),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                      color: Brand.lavender, borderRadius: BorderRadius.circular(8)),
                  child: const Text('You have successfully submitted a loan request',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 14, color: Brand.inkDark)),
                ),
                const SizedBox(height: 16),
                Semantics(
                  header: true,
                  child: Text('${a.productName.isEmpty ? 'Loan' : a.productName} request',
                      style: const TextStyle(
                          fontSize: 18, fontWeight: FontWeight.w700, color: Brand.base100)),
                ),
                const SizedBox(height: 4),
                KvRow('Reference No', a.reference),
                KvRow('Date & Time', formatDateTime(a.createdAt)),
                KvRow('Amount', formatCentavos(a.amountCentavos)),
                KvRow('Tenor', '${a.tenorMonths} months'),
                KvRow('Status', a.stageLabel, divider: false),
                const SizedBox(height: 20),
                PrimaryPill(
                  label: 'View request',
                  onPressed: () => Navigator.of(context).pushAndRemoveUntil(
                      MaterialPageRoute(builder: (_) => DetailScreen(id: a.id)),
                      (r) => r.isFirst),
                ),
                const SizedBox(height: 12),
                SecondaryPill(label: 'Go to Homepage', onPressed: () => _home(context)),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
