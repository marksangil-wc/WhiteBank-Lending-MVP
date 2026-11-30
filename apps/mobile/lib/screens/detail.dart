import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';
import 'common.dart';

class DetailScreen extends StatefulWidget {
  const DetailScreen({super.key, required this.id});
  final String id;
  @override
  State<DetailScreen> createState() => _DetailScreenState();
}

class _DetailScreenState extends State<DetailScreen> {
  ApplicationDetail? _d;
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
      appBar: AppBar(title: Text(d?.summary.reference ?? 'Loan request')),
      body: Column(children: [
        const WakingBanner(),
        Expanded(
          child: d == null && _error == null
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    physics: const AlwaysScrollableScrollPhysics(),
                    children: [
                      if (_error != null) ...[ErrorBox(_error!), const SizedBox(height: 12)],
                      if (d != null) ..._content(d),
                    ],
                  ),
                ),
        ),
      ]),
    );
  }

  List<Widget> _content(ApplicationDetail d) {
    final s = d.summary;
    const gap = SizedBox(height: 12);
    return [
      _Section(children: [
        Row(children: [
          Expanded(
              child: Text(s.reference,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16))),
          StageChip(stage: s.stage, label: s.stageLabel),
        ]),
        const SizedBox(height: 6),
        Text(s.productName),
        const SizedBox(height: 4),
        Text('${formatCentavos(s.amountCentavos)} · ${s.tenorMonths} months',
            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
        if (d.stageDescription.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(d.stageDescription),
        ],
      ]),
      if (d.disbursement != null) ...[gap, _disbursed(d.disbursement!)],
      if (d.steps.isNotEmpty) ...[
        gap,
        _Section(title: 'Progress', children: [
          for (var i = 0; i < d.steps.length; i++)
            _StepRow(step: d.steps[i], last: i == d.steps.length - 1),
        ]),
      ],
      if (d.offer != null) ...[
        gap,
        _Section(title: 'Offer', children: [
          _kv('Monthly instalment', formatCentavos(d.offer!.instalmentCentavos)),
          _kv('Total repayable', formatCentavos(d.offer!.totalRepayableCentavos)),
          _kv('Principal', formatCentavos(d.offer!.principalCentavos)),
          _kv('Tenor', '${d.offer!.tenorMonths} months'),
          _kv('Nominal rate', '${formatBps(d.offer!.annualRateBps)} a year'),
          _kv('Effective rate', '${formatBps(d.offer!.effectiveAnnualRateBps)} a year'),
          _kv('Signed',
              d.offer!.signedAt == null ? 'Not yet signed' : formatDate(d.offer!.signedAt!)),
        ]),
      ],
      if (d.loanAccount != null) ...[
        gap,
        _Section(title: 'Loan account', children: [
          _kv('Account number', d.loanAccount!.accountNumber),
          if (d.loanAccount!.bookedAt != null)
            _kv('Opened', formatDate(d.loanAccount!.bookedAt!)),
        ]),
      ],
      if (d.timeline.isNotEmpty) ...[
        gap,
        _Section(title: 'Timeline', children: [
          for (final t in d.timeline)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Padding(
                  padding: const EdgeInsets.only(top: 6, right: 10),
                  child: Icon(Icons.circle, size: 8, color: stageColor(t.stage)),
                ),
                Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(t.label, style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text(formatDateTime(t.at),
                      style: const TextStyle(fontSize: 12, color: Colors.black54)),
                ])),
              ]),
            ),
        ]),
      ],
      const SizedBox(height: 24),
    ];
  }

  Widget _disbursed(Disbursement x) => Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Brand.green.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: Brand.green, width: 1.5),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Row(children: [
            Icon(Icons.check_circle, color: Brand.green),
            SizedBox(width: 8),
            Text('Disbursed',
                style: TextStyle(
                    color: Brand.green, fontWeight: FontWeight.w700, fontSize: 16)),
          ]),
          const SizedBox(height: 8),
          Text(formatCentavos(x.amountCentavos),
              style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          _kv('Reference', x.reference),
          _kv('Sent to', x.destination),
          if (x.disbursedAt != null) _kv('Date', formatDateTime(x.disbursedAt!)),
        ]),
      );
}

Widget _kv(String k, String v) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: Text(k, style: const TextStyle(color: Colors.black54))),
        const SizedBox(width: 12),
        Flexible(
            child: Text(v,
                textAlign: TextAlign.right,
                style: const TextStyle(fontWeight: FontWeight.w600))),
      ]),
    );

class _Section extends StatelessWidget {
  const _Section({this.title, required this.children});
  final String? title;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (title != null) ...[
              Semantics(
                header: true,
                child: Text(title!,
                    style: const TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 16,
                        color: Brand.inkDark)),
              ),
              const SizedBox(height: 8),
            ],
            ...children,
          ]),
        ),
      );
}

class _StepRow extends StatelessWidget {
  const _StepRow({required this.step, required this.last});
  final ProgressStep step;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final (IconData icon, Color color, String state) = switch (step.state) {
      'done' => (Icons.check_circle, Brand.green, 'done'),
      'current' => (Icons.radio_button_checked, Brand.gold, 'current step'),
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
                        color: Brand.gold.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(6))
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
