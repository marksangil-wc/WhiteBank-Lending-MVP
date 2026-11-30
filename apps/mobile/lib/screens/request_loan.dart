import 'package:flutter/material.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';
import 'common.dart';

const consentText =
    'I consent to WhiteBank running credit bureau, sanctions and identity checks and processing my data for this application';

class RequestLoanScreen extends StatefulWidget {
  const RequestLoanScreen({super.key});
  @override
  State<RequestLoanScreen> createState() => _RequestLoanScreenState();
}

class _RequestLoanScreenState extends State<RequestLoanScreen> {
  final _form = GlobalKey<FormState>();
  final _amount = TextEditingController();
  final _tenor = TextEditingController();
  final _purpose = TextEditingController();
  List<Product>? _products;
  Product? _product;
  bool _consent = false;
  bool _consentError = false;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadProducts();
  }

  Future<void> _loadProducts() async {
    setState(() => _error = null);
    try {
      final p = await api.products();
      if (mounted) {
        setState(() {
        _products = p;
        if (p.length == 1) _product = p.first;
        });
      }
    } catch (e) {
      if (mounted && e is! UnauthorizedException) setState(() => _error = errorText(e));
    }
  }

  String? _validateAmount(String? v) {
    final c = parsePesosToCentavos(v ?? '');
    if (c == null || c <= BigInt.zero) return 'Enter an amount, e.g. 50,000';
    final p = _product;
    if (p != null) {
      final min = BigInt.parse(p.minAmountCentavos);
      final max = BigInt.parse(p.maxAmountCentavos);
      if (c < min || c > max) {
        return 'Amount must be ${formatCentavos(p.minAmountCentavos)} to ${formatCentavos(p.maxAmountCentavos)}';
      }
    }
    return null;
  }

  String? _validateTenor(String? v) {
    final n = int.tryParse(v?.trim() ?? '');
    if (n == null || n <= 0) return 'Enter the number of months';
    final p = _product;
    if (p != null && (n < p.minTenorMonths || n > p.maxTenorMonths)) {
      return 'Tenor must be ${p.minTenorMonths} to ${p.maxTenorMonths} months';
    }
    return null;
  }

  Future<void> _submit() async {
    final ok = _form.currentState!.validate();
    setState(() => _consentError = !_consent);
    if (!ok || !_consent) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final created = await api.createApplication(
        productId: _product!.id,
        amountCentavos: parsePesosToCentavos(_amount.text)!.toString(),
        tenorMonths: int.parse(_tenor.text.trim()),
        purpose: _purpose.text.trim(),
      );
      if (mounted) Navigator.of(context).pop(created);
    } catch (e) {
      if (mounted && e is! UnauthorizedException) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 12);
    final products = _products;
    return Scaffold(
      appBar: AppBar(title: const Text('Request a loan')),
      body: Column(children: [
        const WakingBanner(),
        Expanded(
          child: products == null
              ? Center(
                  child: _error == null
                      ? const CircularProgressIndicator()
                      : Padding(
                          padding: const EdgeInsets.all(20),
                          child: Column(mainAxisSize: MainAxisSize.min, children: [
                            ErrorBox(_error!),
                            gap,
                            FilledButton(
                                onPressed: _loadProducts, child: const Text('Try again')),
                          ]),
                        ))
              : SingleChildScrollView(
                  padding: const EdgeInsets.all(20),
                  child: Form(
                    key: _form,
                    child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          DropdownButtonFormField<Product>(
                            initialValue: _product,
                            isExpanded: true,
                            decoration:
                                InputDecoration(label: requiredLabel('Product')),
                            items: [
                              for (final p in products)
                                DropdownMenuItem(value: p, child: Text(p.name)),
                            ],
                            onChanged: (p) => setState(() => _product = p),
                            validator: (p) => p == null ? 'Choose a product' : null,
                          ),
                          if (_product != null)
                            Padding(
                              padding: const EdgeInsets.only(top: 6),
                              child: Text(
                                '${formatCentavos(_product!.minAmountCentavos)} – '
                                '${formatCentavos(_product!.maxAmountCentavos)} · '
                                '${_product!.minTenorMonths}–${_product!.maxTenorMonths} months · '
                                '${formatBps(_product!.annualRateBps)} a year',
                                style: const TextStyle(fontSize: 12, color: Brand.blue),
                              ),
                            ),
                          gap,
                          TextFormField(
                            controller: _amount,
                            keyboardType:
                                const TextInputType.numberWithOptions(decimal: true),
                            decoration: InputDecoration(
                                label: requiredLabel('Amount (₱)'), prefixText: '₱ '),
                            validator: _validateAmount,
                          ),
                          gap,
                          TextFormField(
                            controller: _tenor,
                            keyboardType: TextInputType.number,
                            decoration:
                                InputDecoration(label: requiredLabel('Tenor (months)')),
                            validator: _validateTenor,
                          ),
                          gap,
                          TextFormField(
                            controller: _purpose,
                            maxLines: 2,
                            decoration: InputDecoration(label: requiredLabel('Purpose')),
                            validator: (v) => (v == null || v.trim().isEmpty)
                                ? 'Tell us what the loan is for'
                                : null,
                          ),
                          gap,
                          CheckboxListTile(
                            value: _consent,
                            contentPadding: EdgeInsets.zero,
                            controlAffinity: ListTileControlAffinity.leading,
                            onChanged: (v) => setState(() {
                              _consent = v ?? false;
                              if (_consent) _consentError = false;
                            }),
                            title: requiredLabel(consentText),
                            subtitle: _consentError
                                ? const Text('You must give consent to continue',
                                    style: TextStyle(color: Brand.red))
                                : null,
                          ),
                          if (_error != null) ...[gap, ErrorBox(_error!)],
                          const SizedBox(height: 20),
                          FilledButton(
                            onPressed: _busy ? null : _submit,
                            child: _busy
                                ? const SizedBox(
                                    width: 20,
                                    height: 20,
                                    child: CircularProgressIndicator(strokeWidth: 2))
                                : const Text('Submit request'),
                          ),
                        ]),
                  ),
                ),
        ),
      ]),
    );
  }
}
