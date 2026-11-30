import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';
import 'common.dart';
import 'detail.dart';
import 'landing.dart';
import 'loan_products.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with RouteAware {
  List<ApplicationSummary>? _items;
  Wallet? _wallet;
  String? _firstName;
  String? _error;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final route = ModalRoute.of(context);
    if (route != null) routeObserver.subscribe(this, route);
  }

  @override
  void dispose() {
    routeObserver.unsubscribe(this);
    super.dispose();
  }

  /// Back on Home from any screen (including flows that replaced the stack, like Receipt → request): reload.
  @override
  void didPopNext() => _load();

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() => Future.wait([_loadWallet(), _loadApplications()]);

  Future<void> _loadWallet() async {
    try {
      final w = await api.wallet();
      if (mounted) setState(() => _wallet = w);
    } catch (_) {
      // The loan list shows the error; the wallet keeps its last value.
    }
  }

  Future<void> _loadApplications() async {
    try {
      final items = await api.applications();
      if (mounted) {
        setState(() {
          _items = items;
          _error = null;
        });
      }
      if (_firstName == null) {
        final me = await api.me();
        final first = me.fullName.trim().split(RegExp(r'\s+')).first;
        if (mounted) setState(() => _firstName = first);
      }
    } catch (e) {
      if (mounted && e is! UnauthorizedException) {
        setState(() => _error = errorText(e));
      }
    }
  }

  Future<void> _signOut() async {
    await api.signOut();
    if (!mounted) return;
    Navigator.of(context).pushAndRemoveUntil(
      MaterialPageRoute(builder: (_) => const LandingScreen()),
      (_) => false,
    );
  }

  Future<void> _open(String id) async {
    await Navigator.of(context)
        .push(MaterialPageRoute(builder: (_) => DetailScreen(id: id)));
    _load();
  }

  Future<void> _request() async {
    await Navigator.of(context)
        .push(MaterialPageRoute(builder: (_) => const LoanProductsScreen()));
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final items = _items;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        body: WavePage(
          child: RefreshIndicator(
            onRefresh: _load,
            child: ListView(
              padding: EdgeInsets.zero,
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                _Header(firstName: _firstName, onSignOut: _signOut),
                const WakingBanner(),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (_error != null) ...[
                        ErrorBox(_error!),
                        const SizedBox(height: 12),
                      ],
                      if (_wallet != null) ...[
                        WalletCard(_wallet!),
                        const SizedBox(height: 12),
                      ],
                      if (items == null && _error == null)
                        const Padding(
                          padding: EdgeInsets.all(32),
                          child: Center(child: CircularProgressIndicator()),
                        ),
                      if (items != null && items.isEmpty)
                        const WbCard(
                          children: [
                            Icon(
                              Icons.request_page_outlined,
                              size: 48,
                              color: Brand.ink,
                            ),
                            SizedBox(height: 12),
                            Text(
                              'No loan requests yet',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            SizedBox(height: 4),
                            Text(
                              'Open Loan Services below to request a personal loan.',
                              textAlign: TextAlign.center,
                              style: TextStyle(color: Brand.base80),
                            ),
                          ],
                        ),
                      for (final a in items ?? const <ApplicationSummary>[])
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: LoanCard(a, onTap: () => _open(a.id)),
                        ),
                      const SizedBox(height: 4),
                      WbCard(
                        title: 'Our Services',
                        children: [_ServiceTile(onTap: _request)],
                      ),
                      if (_wallet != null) ...[
                        const SizedBox(height: 12),
                        TransactionsCard(_wallet!.transactions),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.firstName, required this.onSignOut});
  final String? firstName;
  final VoidCallback onSignOut;
  @override
  Widget build(BuildContext context) => Stack(
    children: [
      Positioned.fill(
        child: Image.asset(
          'assets/hero.png',
          fit: BoxFit.cover,
          color: Colors.black.withValues(alpha: 0.6),
          colorBlendMode: BlendMode.darken,
          excludeFromSemantics: true,
        ),
      ),
      SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 8, 12, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Logomark(width: 36, white: true),
                  const Spacer(),
                  IconButton(
                    tooltip: 'Sign out',
                    onPressed: onSignOut,
                    icon: const Icon(
                      Icons.logout,
                      color: Brand.inkDark,
                      size: 20,
                    ),
                    style: IconButton.styleFrom(
                      backgroundColor: Brand.lavender,
                      fixedSize: const Size(40, 40),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              Semantics(
                header: true,
                child: Text(
                  'Welcome Back!\n${firstName ?? ''}'.trimRight(),
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 26,
                    height: 1.2,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'Today is ${DateFormat('d MMM yyyy').format(DateTime.now())}',
                style: const TextStyle(color: Colors.white, fontSize: 15),
              ),
            ],
          ),
        ),
      ),
    ],
  );
}

/// The borrower's savings account, in the dashboard's "Savings Account" style.
class WalletCard extends StatelessWidget {
  const WalletCard(this.w, {super.key});
  final Wallet w;
  @override
  Widget build(BuildContext context) {
    final balance = formatCentavos(w.availableBalanceCentavos);
    return Semantics(
      label:
          '${w.accountName} ending ${last4(w.accountNumber)}, '
          'available balance $balance${w.simulated ? ', simulated account' : ''}',
      excludeSemantics: true,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      '${w.accountName} *** ${last4(w.accountNumber)}',
                      style: const TextStyle(
                        fontSize: 14,
                        color: Brand.inkDark,
                      ),
                    ),
                  ),
                  const Icon(
                    Icons.account_balance_wallet_outlined,
                    color: Brand.ink,
                    size: 24,
                  ),
                ],
              ),
              const SizedBox(height: 12),
              const Text(
                'Available Balance',
                style: TextStyle(fontSize: 13, color: Brand.base80),
              ),
              const SizedBox(height: 2),
              Text(
                balance,
                style: const TextStyle(
                  fontSize: 26,
                  fontWeight: FontWeight.w700,
                  color: Brand.inkDark,
                ),
              ),
              if (w.simulated) ...[
                const SizedBox(height: 6),
                const Text(
                  'Simulated account',
                  style: TextStyle(fontSize: 11, color: Brand.base80),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// "Latest Transactions": wallet credits such as loan payouts.
class TransactionsCard extends StatelessWidget {
  const TransactionsCard(this.items, {super.key});
  final List<WalletTransaction> items;
  @override
  Widget build(BuildContext context) => WbCard(
    title: 'Latest Transactions',
    children: [
      if (items.isEmpty)
        const Padding(
          padding: EdgeInsets.symmetric(vertical: 8),
          child: Text(
            'No transactions yet',
            style: TextStyle(color: Brand.base80),
          ),
        ),
      for (var i = 0; i < items.length; i++)
        Semantics(
          label:
              '${items[i].description}, ${formatDate(items[i].at)}, '
              'credit ${formatCentavos(items[i].amountCentavos)}',
          excludeSemantics: true,
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            items[i].description,
                            style: const TextStyle(
                              fontWeight: FontWeight.w600,
                              fontSize: 14,
                              color: Brand.inkDark,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            formatDate(items[i].at),
                            style: const TextStyle(
                              fontSize: 12,
                              color: Brand.base80,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    Text(
                      '+${formatCentavos(items[i].amountCentavos)}',
                      style: const TextStyle(
                        color: Brand.green,
                        fontWeight: FontWeight.w700,
                        fontSize: 14,
                      ),
                    ),
                  ],
                ),
              ),
              if (i < items.length - 1) const Divider(),
            ],
          ),
        ),
    ],
  );
}

/// A loan request in the dashboard's "Salary Account" card style.
class LoanCard extends StatelessWidget {
  const LoanCard(this.a, {super.key, required this.onTap});
  final ApplicationSummary a;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final idx = stageProgressIndex(a.stage);
    final ref = a.reference;
    final last4 = ref.length > 4 ? ref.substring(ref.length - 4) : ref;
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Text(
                      '${a.productName} *** $last4',
                      style: const TextStyle(
                        fontSize: 14,
                        color: Brand.inkDark,
                      ),
                    ),
                  ),
                  const Icon(
                    Icons.arrow_circle_right,
                    color: Brand.ink,
                    size: 28,
                  ),
                ],
              ),
              Text(
                '${a.tenorMonths} months',
                style: const TextStyle(fontSize: 11, color: Brand.base80),
              ),
              const SizedBox(height: 12),
              Text(
                formatCentavos(a.amountCentavos),
                style: const TextStyle(
                  fontSize: 26,
                  fontWeight: FontWeight.w700,
                  color: Brand.inkDark,
                ),
              ),
              const SizedBox(height: 10),
              StageProgressBar(index: idx),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (idx == null)
                    StageChip(stage: a.stage, label: a.stageLabel)
                  else
                    Text(
                      'Step ${idx + 1} of $progressStepCount · ${a.stageLabel}',
                      style: const TextStyle(fontSize: 13, color: Brand.base80),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 7-segment progress bar. [index] null means the request stopped.
class StageProgressBar extends StatelessWidget {
  const StageProgressBar({super.key, required this.index});
  final int? index;
  @override
  Widget build(BuildContext context) => Semantics(
    label: index == null
        ? 'Progress stopped'
        : 'Step ${index! + 1} of $progressStepCount',
    excludeSemantics: true,
    child: Row(
      children: [
        for (var i = 0; i < progressStepCount; i++) ...[
          if (i > 0) const SizedBox(width: 4),
          Expanded(
            child: Container(
              key: ValueKey(
                'seg-$i-${index != null && i <= index! ? 'on' : 'off'}',
              ),
              height: 8,
              decoration: BoxDecoration(
                color: index != null && i <= index!
                    ? Brand.inkDark
                    : Brand.divider,
                borderRadius: BorderRadius.circular(4),
              ),
            ),
          ),
        ],
      ],
    ),
  );
}

class _ServiceTile extends StatelessWidget {
  const _ServiceTile({required this.onTap});
  final VoidCallback onTap;
  @override
  // Announced as a button: an InkWell alone only exposes a tap action, not the button role.
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: 'Loan Services: request a personal loan',
    excludeSemantics: true,
    onTap: onTap,
    child: Material(
      color: Brand.page,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: const Padding(
          padding: EdgeInsets.all(16),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Loan Services',
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w600,
                        color: Brand.inkDark,
                      ),
                    ),
                    SizedBox(height: 6),
                    Text(
                      'Request a personal loan in minutes',
                      style: TextStyle(fontSize: 13, color: Brand.base80),
                    ),
                  ],
                ),
              ),
              SizedBox(width: 8),
              Icon(Icons.arrow_circle_right, color: Brand.ink, size: 28),
            ],
          ),
        ),
      ),
    ),
  );
}
