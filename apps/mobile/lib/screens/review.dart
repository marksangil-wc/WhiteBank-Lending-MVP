import 'package:flutter/material.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';
import 'common.dart';
import 'receipt.dart';

const consentText =
    'I consent to WhiteBank running credit bureau, sanctions and identity checks and processing my data for this application';

/// "Review": the loan request before it is sent, with the required consent.
class ReviewScreen extends StatefulWidget {
  const ReviewScreen({
    super.key,
    required this.product,
    required this.amountCentavos,
    required this.tenorMonths,
    required this.purpose,
  });
  final Product product;
  final String amountCentavos;
  final int tenorMonths;
  final String purpose;
  @override
  State<ReviewScreen> createState() => _ReviewScreenState();
}

class _ReviewScreenState extends State<ReviewScreen> {
  bool _consent = false;
  bool _busy = false;
  String? _error;

  Future<void> _submit() async {
    if (!_consent) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final created = await api.createApplication(
        productId: widget.product.id,
        amountCentavos: widget.amountCentavos,
        tenorMonths: widget.tenorMonths,
        purpose: widget.purpose,
      );
      if (!mounted) return;
      Navigator.of(context).pushAndRemoveUntil(
          MaterialPageRoute(builder: (_) => ReceiptScreen(created: created)),
          (r) => r.isFirst);
    } catch (e) {
      if (mounted && e is! UnauthorizedException) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: wbAppBar(context, 'Review'),
        body: WavePage(
          child: Column(children: [
            const WakingBanner(),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      KvRow('Product', widget.product.name),
                      KvRow('Amount', formatCentavos(widget.amountCentavos)),
                      KvRow('Tenor', '${widget.tenorMonths} months'),
                      KvRow('Interest rate',
                          '${formatBps(widget.product.annualRateBps)} a year'),
                      KvRow('Purpose', widget.purpose, divider: false),
                      const SizedBox(height: 8),
                      CheckboxListTile(
                        key: const Key('consent'),
                        value: _consent,
                        contentPadding: EdgeInsets.zero,
                        controlAffinity: ListTileControlAffinity.leading,
                        activeColor: Brand.ink,
                        onChanged: _busy ? null : (v) => setState(() => _consent = v ?? false),
                        title: requiredLabel(consentText),
                      ),
                      if (_error != null) ...[const SizedBox(height: 12), ErrorBox(_error!)],
                      const SizedBox(height: 20),
                      PrimaryPill(
                        label: 'Submit request',
                        busy: _busy,
                        onPressed: _consent ? _submit : null,
                      ),
                      const SizedBox(height: 12),
                      SecondaryPill(
                        label: 'Cancel',
                        onPressed: _busy
                            ? null
                            : () => Navigator.of(context).popUntil((r) => r.isFirst),
                      ),
                    ]),
                  ),
                ),
              ),
            ),
          ]),
        ),
      );
}
