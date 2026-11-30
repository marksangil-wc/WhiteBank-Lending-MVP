import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';
import 'common.dart';

/// "Loan Details": follows one request; refreshes every 20 s and on pull.
class DetailScreen extends StatefulWidget {
  const DetailScreen({super.key, required this.id});
  final String id;
  @override
  State<DetailScreen> createState() => _DetailScreenState();
}

class _DetailScreenState extends State<DetailScreen> {
  ApplicationDetail? _d;
  String? _walletAccount;
  String? _error;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 20), (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final d = await api.application(widget.id);
      if (d.disbursement != null && _walletAccount == null) {
        try {
          _walletAccount = (await api.wallet()).accountNumber;
        } on UnauthorizedException {
          rethrow;
        } catch (_) {
          // Fall back to the destination the API gave the disbursement.
        }
      }
      if (mounted) {
        setState(() {
          _d = d;
          _error = null;
        });
      }
    } on UnauthorizedException {
      _timer?.cancel();
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _d;
    return Scaffold(
      appBar: wbAppBar(context, 'Loan Details'),
      body: Column(children: [
        const WakingBanner(),
        Expanded(
          child: d == null && _error == null
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: EdgeInsets.zero,
                    physics: const AlwaysScrollableScrollPhysics(),
                    children: [
                      if (_error != null)
                        Padding(
                            padding: const EdgeInsets.all(16), child: ErrorBox(_error!)),
                      if (d != null) LoanDetailsBody(d, walletAccountNumber: _walletAccount),
                    ],
                  ),
                ),
        ),
      ]),
    );
  }
}

/// The content of the Loan Details screen for one request.
class LoanDetailsBody extends StatelessWidget {
  const LoanDetailsBody(this.d, {super.key, this.walletAccountNumber});
  final ApplicationDetail d;

  /// The borrower's WhiteBank Savings account the loan was paid into.
  final String? walletAccountNumber;

  @override
  Widget build(BuildContext context) {
    final s = d.summary;
    final offer = d.offer;
    final account = d.loanAccount;
    const gap = SizedBox(height: 12);
    final timeline = [...d.timeline]..sort((a, b) => b.at.compareTo(a.at));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Container(
        color: Brand.topBar,
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
        child: Column(children: [
          const Text('Loan Amount',
              style: TextStyle(color: Color(0xFFB5B5B5), fontSize: 15)),
          const SizedBox(height: 4),
          Text(formatCentavos(s.amountCentavos),
              textAlign: TextAlign.center,
              style: const TextStyle(
                  color: Colors.white, fontSize: 32, fontWeight: FontWeight.w700)),
          const SizedBox(height: 10),
          StageChip(stage: s.stage, label: s.stageLabel, onDark: true),
          if (d.stageDescription.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(d.stageDescription,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Color(0xFFD6D6D6), fontSize: 14)),
          ],
        ]),
      ),
      Container(
        decoration: const BoxDecoration(
          image: DecorationImage(image: AssetImage('assets/bg.png'), fit: BoxFit.cover),
          color: Brand.page,
        ),
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          WbCard(title: 'Loan Details', children: [
            KvRow('Reference', s.reference),
            KvRow('Product', s.productName),
            KvRow('Duration', '${s.tenorMonths} months',
                divider: offer != null || account != null),
            if (offer != null) ...[
              KvRow('Interest Rate', '${formatBps(offer.annualRateBps)} P.A.'),
              KvRow('Monthly Payment', formatCentavos(offer.instalmentCentavos)),
              KvRow('Total Repayable', formatCentavos(offer.totalRepayableCentavos)),
              KvRow('Effective rate', '${formatBps(offer.effectiveAnnualRateBps)} P.A.',
                  divider: account != null),
            ],
            if (account != null)
              KvRow(
                'Account Number',
                account.accountNumber,
                divider: false,
                trailing: IconButton(
                  tooltip: 'Copy account number',
                  icon: const Icon(Icons.copy, size: 20, color: Brand.inkDark),
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: account.accountNumber));
                    if (context.mounted) {
                      ScaffoldMessenger.of(context)
                          .showSnackBar(const SnackBar(content: Text('Copied')));
                    }
                  },
                ),
              ),
          ]),
          if (d.disbursement != null) ...[
              gap,
              DisbursementCard(d.disbursement!,
                  walletAccountNumber: walletAccountNumber,
                  onViewWallet: () => Navigator.of(context).popUntil((r) => r.isFirst)),
            ],
          if (d.steps.isNotEmpty) ...[
            gap,
            WbCard(title: 'Progress', children: [
              for (var i = 0; i < d.steps.length; i++)
                _StepRow(step: d.steps[i], last: i == d.steps.length - 1),
            ]),
          ],
          if (timeline.isNotEmpty) ...[
            gap,
            WbCard(title: 'Latest Activity', children: [
              for (var i = 0; i < timeline.length; i++)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Padding(
                      padding: const EdgeInsets.only(top: 5, right: 10),
                      child: Icon(Icons.circle, size: 8, color: stageColor(timeline[i].stage)),
                    ),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(timeline[i].label,
                            style: const TextStyle(
                                fontWeight: FontWeight.w600,
                                fontSize: 15,
                                color: Brand.inkDark)),
                        const SizedBox(height: 2),
                        Text(formatDateTime(timeline[i].at),
                            style: const TextStyle(fontSize: 13, color: Brand.base80)),
                      ]),
                    ),
                  ]),
                ),
            ]),
          ],
        ]),
      ),
    ]);
  }
}

/// Receipt-style card shown once the loan has been disbursed.
class DisbursementCard extends StatelessWidget {
  const DisbursementCard(this.x,
      {super.key, this.walletAccountNumber, this.onViewWallet});
  final Disbursement x;
  final String? walletAccountNumber;
  final VoidCallback? onViewWallet;
  @override
  Widget build(BuildContext context) => WbCard(children: [
        Row(children: [
          const Icon(Icons.check_circle, color: Brand.green, size: 28),
          const SizedBox(width: 8),
          Semantics(
            header: true,
            child: const Text('Disbursed',
                style: TextStyle(
                    color: Brand.green, fontWeight: FontWeight.w700, fontSize: 17)),
          ),
        ]),
        const SizedBox(height: 8),
        Text(formatCentavos(x.amountCentavos),
            style: const TextStyle(
                fontSize: 24, fontWeight: FontWeight.w700, color: Brand.inkDark)),
        KvRow('Reference', x.reference),
        KvRow(
            'Sent to',
            walletAccountNumber == null || walletAccountNumber!.isEmpty
                ? x.destination
                : 'WhiteBank Savings •••• ${last4(walletAccountNumber!)}',
            divider: x.disbursedAt != null),
        if (x.disbursedAt != null)
          KvRow('Date', formatDateTime(x.disbursedAt!), divider: false),
        if (onViewWallet != null) ...[
          const SizedBox(height: 12),
          SecondaryPill(label: 'View wallet', onPressed: onViewWallet),
        ],
      ]);
}

class _StepRow extends StatelessWidget {
  const _StepRow({required this.step, required this.last});
  final ProgressStep step;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final (IconData icon, Color color, String state) = switch (step.state) {
      'done' => (Icons.check_circle, Brand.green, 'done'),
      'current' => (Icons.radio_button_checked, Brand.ink, 'current step'),
      'stopped' => (Icons.cancel, Brand.red, 'stopped'),
      _ => (Icons.radio_button_unchecked, Colors.black26, 'not started'),
    };
    final current = step.state == 'current';
    return Semantics(
      label: '${step.label}, $state',
      excludeSemantics: true,
      child: IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Column(children: [
            Icon(icon, color: color, size: 24),
            if (!last)
              Expanded(
                  child: Container(
                      width: 2,
                      color: step.state == 'done' ? Brand.green : Colors.black12)),
          ]),
          const SizedBox(width: 12),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(top: 2, bottom: 16),
              child: Container(
                padding: current
                    ? const EdgeInsets.symmetric(horizontal: 8, vertical: 2)
                    : EdgeInsets.zero,
                decoration: current
                    ? BoxDecoration(
                        color: Brand.lavender, borderRadius: BorderRadius.circular(6))
                    : null,
                child: Text(step.label,
                    style: TextStyle(
                      fontWeight: current ? FontWeight.w700 : FontWeight.w400,
                      color: step.state == 'todo' ? Colors.black45 : Brand.inkDark,
                    )),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}
