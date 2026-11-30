import 'package:flutter/material.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';
import 'common.dart';
import 'loan_form.dart';

/// One-line product terms: "₱10,000.00 – ₱500,000.00 · 6–36 months · 24.00% a year".
String productTerms(Product p) =>
    '${formatCentavos(p.minAmountCentavos)} – '
    '${formatCentavos(p.maxAmountCentavos)} · '
    '${p.minTenorMonths}–${p.maxTenorMonths} months · '
    '${formatBps(p.annualRateBps)} a year';

/// "Loan Application": one row per product.
class LoanProductsScreen extends StatefulWidget {
  const LoanProductsScreen({super.key});
  @override
  State<LoanProductsScreen> createState() => _LoanProductsScreenState();
}

class _LoanProductsScreenState extends State<LoanProductsScreen> {
  List<Product>? _products;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final p = await api.products();
      if (mounted) setState(() => _products = p);
    } catch (e) {
      if (mounted && e is! UnauthorizedException) {
        setState(() => _error = errorText(e));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final products = _products;
    return Scaffold(
      appBar: wbAppBar(context, 'Loan Application'),
      body: WavePage(
        child: Column(
          children: [
            const WakingBanner(),
            Expanded(
              child: RefreshIndicator(
                onRefresh: _load,
                child: ListView(
                  padding: const EdgeInsets.all(20),
                  physics: const AlwaysScrollableScrollPhysics(),
                  children: [
                    if (_error != null) ...[
                      ErrorBox(_error!),
                      const SizedBox(height: 12),
                      PrimaryPill(label: 'Try again', onPressed: _load),
                    ],
                    if (products == null && _error == null)
                      const Padding(
                        padding: EdgeInsets.all(32),
                        child: Center(child: CircularProgressIndicator()),
                      ),
                    if (products != null && products.isEmpty)
                      const Text(
                        'No loan products are available right now.',
                        textAlign: TextAlign.center,
                      ),
                    for (final p in products ?? const <Product>[])
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Semantics(
                          button: true,
                          label:
                              '${p.name}, ${formatCentavos(p.minAmountCentavos)} to ${formatCentavos(p.maxAmountCentavos)}, ${p.minTenorMonths} to ${p.maxTenorMonths} months',
                          excludeSemantics: true,
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => LoanFormScreen(product: p),
                            ),
                          ),
                          child: Material(
                            // Rows sit lighter than the lavender page, as in the Figma "Loan Application" list.
                            color: const Color(0xFFF4F3FA),
                            borderRadius: BorderRadius.circular(12),
                            child: InkWell(
                              borderRadius: BorderRadius.circular(12),
                              onTap: () => Navigator.of(context).push(
                                MaterialPageRoute(
                                  builder: (_) => LoanFormScreen(product: p),
                                ),
                              ),
                              child: Padding(
                                padding: const EdgeInsets.all(16),
                                child: Row(
                                  children: [
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            p.name,
                                            style: const TextStyle(
                                              fontSize: 16,
                                              fontWeight: FontWeight.w600,
                                              color: Brand.inkDark,
                                            ),
                                          ),
                                          const SizedBox(height: 4),
                                          Text(
                                            productTerms(p),
                                            style: const TextStyle(
                                              fontSize: 12,
                                              color: Brand.base80,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    const Icon(
                                      Icons.chevron_right,
                                      color: Brand.inkDark,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
