import 'dart:async';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';
import 'common.dart';
import 'identity.dart';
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
    this.initialCheck,
    this.loadIdentity = true,
  });
  final Product product;
  final String amountCentavos;
  final int tenorMonths;
  final String purpose;

  /// The identity check to start with (tests); loaded from the API otherwise.
  final EkycCheck? initialCheck;
  final bool loadIdentity;
  @override
  State<ReviewScreen> createState() => _ReviewScreenState();
}

class _ReviewScreenState extends State<ReviewScreen> with WidgetsBindingObserver {
  bool _consent = false;
  bool _busy = false;
  String? _error;

  EkycCheck? _check;
  bool _idLoading = false;
  bool _idBusy = false;
  String? _idError;
  bool _polling = false;

  bool get _verified => _check?.isVerified() ?? false;

  @override
  void initState() {
    super.initState();
    _check = widget.initialCheck;
    WidgetsBinding.instance.addObserver(this);
    if (widget.loadIdentity) _loadLatest();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && (_check?.pending ?? false)) _poll();
  }

  Future<void> _loadLatest() async {
    setState(() => _idLoading = true);
    try {
      final c = await api.latestEkyc();
      if (mounted) setState(() => _check = c);
      if (c != null && c.pending) _poll();
    } catch (e) {
      if (mounted && e is! UnauthorizedException) setState(() => _idError = errorText(e));
    } finally {
      if (mounted) setState(() => _idLoading = false);
    }
  }

  /// Re-fetches the pending check once.
  Future<void> _refresh() async {
    final c = _check;
    if (c == null) return;
    setState(() {
      _idBusy = true;
      _idError = null;
    });
    try {
      final next = await api.ekyc(c.id);
      if (mounted) setState(() => _check = next);
    } catch (e) {
      if (mounted && e is! UnauthorizedException) setState(() => _idError = errorText(e));
    } finally {
      if (mounted) setState(() => _idBusy = false);
    }
  }

  /// Re-fetches up to 5 times, 2 s apart, while the check stays PENDING.
  Future<void> _poll() async {
    if (_polling) return;
    _polling = true;
    try {
      for (var i = 0; i < 5 && mounted; i++) {
        if (i > 0) await Future<void>.delayed(const Duration(seconds: 2));
        if (!mounted || !(_check?.pending ?? false)) break;
        await _refresh();
        if (!(_check?.pending ?? false)) break;
      }
    } finally {
      _polling = false;
    }
  }

  Future<void> _verify() async {
    setState(() {
      _idBusy = true;
      _idError = null;
    });
    EkycCheck c;
    try {
      c = await api.startEkyc();
      if (mounted) setState(() => _check = c);
    } catch (e) {
      if (mounted && e is! UnauthorizedException) setState(() => _idError = errorText(e));
      return;
    } finally {
      if (mounted) setState(() => _idBusy = false);
    }
    final url = c.verificationUrl;
    if (url != null) {
      try {
        final ok = await launchUrl(Uri.parse(url), mode: LaunchMode.inAppBrowserView);
        if (!ok && mounted) {
          setState(() => _idError = 'Could not open the verification page.');
        }
      } catch (_) {
        if (mounted) setState(() => _idError = 'Could not open the verification page.');
      }
    }
    // launchUrl returns when the in-app browser is presented; the resume
    // observer and this poll pick up the result when the user comes back.
    if (mounted) unawaited(_poll());
  }

  Future<void> _submit() async {
    if (!_consent || !_verified) return;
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
                      IdentityVerificationCard(
                        check: _check,
                        loading: _idLoading,
                        busy: _idBusy,
                        error: _idError,
                        onVerify: _verify,
                        onRefresh: _refresh,
                      ),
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
                      if (!_verified) ...[
                        const SizedBox(height: 12),
                        const Text('Verify your identity to submit this request.',
                            textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 13, color: Brand.base80)),
                      ],
                      const SizedBox(height: 20),
                      PrimaryPill(
                        label: 'Submit request',
                        busy: _busy,
                        onPressed: _consent && _verified ? _submit : null,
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
