import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import 'common.dart';
import 'loan_products.dart';
import 'review.dart';

/// Loan form (Bills Payment form style): product tile, then amount, tenor, purpose.
class LoanFormScreen extends StatefulWidget {
  const LoanFormScreen({super.key, required this.product});
  final Product product;
  @override
  State<LoanFormScreen> createState() => _LoanFormScreenState();
}

class _LoanFormScreenState extends State<LoanFormScreen> {
  final _form = GlobalKey<FormState>();
  final _amount = TextEditingController();
  final _tenor = TextEditingController();
  final _purpose = TextEditingController();

  String? _validateAmount(String? v) {
    final c = parsePesosToCentavos(v ?? '');
    if (c == null || c <= BigInt.zero) return 'Enter an amount, e.g. 50,000';
    final p = widget.product;
    final min = BigInt.parse(p.minAmountCentavos);
    final max = BigInt.parse(p.maxAmountCentavos);
    if (c < min || c > max) {
      return 'Amount must be ${formatCentavos(p.minAmountCentavos)} to ${formatCentavos(p.maxAmountCentavos)}';
    }
    return null;
  }

  String? _validateTenor(String? v) {
    final n = int.tryParse(v?.trim() ?? '');
    if (n == null || n <= 0) return 'Enter the number of months';
    final p = widget.product;
    if (n < p.minTenorMonths || n > p.maxTenorMonths) {
      return 'Tenor must be ${p.minTenorMonths} to ${p.maxTenorMonths} months';
    }
    return null;
  }

  void _next() {
    if (!_form.currentState!.validate()) return;
    Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => ReviewScreen(
              product: widget.product,
              amountCentavos: parsePesosToCentavos(_amount.text)!.toString(),
              tenorMonths: int.parse(_tenor.text.trim()),
              purpose: _purpose.text.trim(),
            )));
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.product;
    const title = TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: Brand.base100);
    return Scaffold(
      appBar: wbAppBar(context, 'Request a Loan'),
      body: WavePage(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Form(
            key: _form,
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Container(
                color: Colors.white,
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Semantics(header: true, child: const Text('Loan Product', style: title)),
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                        color: Brand.lavender, borderRadius: BorderRadius.circular(8)),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(p.name,
                          style: const TextStyle(
                              fontSize: 16, fontWeight: FontWeight.w700, color: Brand.inkDark)),
                      const SizedBox(height: 4),
                      Text(productTerms(p),
                          style: const TextStyle(fontSize: 13, color: Brand.base100)),
                    ]),
                  ),
                ]),
              ),
              const SizedBox(height: 12),
              Container(
                color: Colors.white,
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Semantics(header: true, child: const Text('Loan Details', style: title)),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _amount,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: InputDecoration(
                        label: requiredLabel('Amount (₱)'),
                        prefixText: '₱ ',
                        hintText: '0.00'),
                    validator: _validateAmount,
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: _tenor,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                        label: requiredLabel('Tenor (months)'),
                        hintText: '${p.minTenorMonths}–${p.maxTenorMonths}'),
                    validator: _validateTenor,
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: _purpose,
                    maxLines: 2,
                    decoration: InputDecoration(label: requiredLabel('Purpose')),
                    validator: (v) => (v == null || v.trim().isEmpty)
                        ? 'Tell us what the loan is for'
                        : null,
                  ),
                  const SizedBox(height: 20),
                  PrimaryPill(label: 'Next', onPressed: _next),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}
