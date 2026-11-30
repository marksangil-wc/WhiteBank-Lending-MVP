import 'package:flutter/material.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';
import 'common.dart';
import 'detail.dart';
import 'request_loan.dart';
import 'sign_in.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  List<ApplicationSummary>? _items;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final items = await api.applications();
      if (mounted) {
        setState(() {
        _items = items;
        _error = null;
        });
      }
    } catch (e) {
      if (mounted && e is! UnauthorizedException) setState(() => _error = errorText(e));
    }
  }

  Future<void> _signOut() async {
    await api.signOut();
    if (!mounted) return;
    Navigator.of(context).pushAndRemoveUntil(
        MaterialPageRoute(builder: (_) => const SignInScreen()), (_) => false);
  }

  Future<void> _open(String id) async {
    await Navigator.of(context)
        .push(MaterialPageRoute(builder: (_) => DetailScreen(id: id)));
    _load();
  }

  Future<void> _request() async {
    final created = await Navigator.of(context).push<ApplicationSummary>(
        MaterialPageRoute(builder: (_) => const RequestLoanScreen()));
    _load();
    if (created != null && mounted) _open(created.id);
  }

  @override
  Widget build(BuildContext context) {
    final items = _items;
    Widget body;
    if (items == null && _error == null) {
      body = const Center(child: CircularProgressIndicator());
    } else {
      body = RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            if (_error != null) ...[ErrorBox(_error!), const SizedBox(height: 12)],
            if (items != null && items.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Column(children: [
                  Icon(Icons.request_page_outlined, size: 56, color: Brand.ink),
                  SizedBox(height: 12),
                  Text('No loan requests yet',
                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
                  SizedBox(height: 4),
                  Text('Tap "Request a loan" to get started.',
                      textAlign: TextAlign.center),
                ]),
              ),
            for (final a in items ?? const <ApplicationSummary>[])
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: _LoanCard(a, onTap: () => _open(a.id)),
              ),
            const SizedBox(height: 72),
          ],
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(
        title: const Text('My loans'),
        actions: [
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: _signOut,
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: Brand.gold,
        foregroundColor: Colors.white,
        onPressed: _request,
        icon: const Icon(Icons.add),
        label: const Text('Request a loan'),
      ),
      body: Column(children: [const WakingBanner(), Expanded(child: body)]),
    );
  }
}

class _LoanCard extends StatelessWidget {
  const _LoanCard(this.a, {required this.onTap});
  final ApplicationSummary a;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Card(
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(
                    child: Text(a.reference,
                        style: const TextStyle(
                            fontWeight: FontWeight.w700, color: Brand.inkDark))),
                StageChip(stage: a.stage, label: a.stageLabel),
              ]),
              const SizedBox(height: 6),
              Text(a.productName),
              const SizedBox(height: 6),
              Text('${formatCentavos(a.amountCentavos)} · ${a.tenorMonths} months',
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
              const SizedBox(height: 6),
              Text('Updated ${formatDateTime(a.updatedAt)}',
                  style: const TextStyle(fontSize: 12, color: Colors.black54)),
            ]),
          ),
        ),
      );
}
