import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:whitebank_customer/api.dart';
import 'package:whitebank_customer/screens/detail.dart';
import 'package:whitebank_customer/screens/home.dart';
import 'package:whitebank_customer/screens/review.dart';
import 'package:whitebank_customer/theme.dart';

Widget _wrap(Widget w) => MaterialApp(theme: buildTheme(), home: w);

Map<String, dynamic> _walletJson({List<Map<String, dynamic>>? tx, String bal = '15000000'}) => {
      'accountName': 'WhiteBank Savings',
      'accountNumber': 'SIM-CASA-1A2B3C4D',
      'availableBalanceCentavos': bal,
      'simulated': true,
      'transactions': tx ?? [],
    };

Map<String, dynamic> _ekycJson(String status,
        {String provider = 'TENCENT_EKYC', String? completedAt, Object? similarity}) =>
    {
      'id': 'k1',
      'provider': provider,
      'status': status,
      'message': status == 'FAILED' ? 'Face did not match' : 'ok',
      'similarity': similarity,
      'documentPassed': true,
      'attempts': 1,
      'createdAt': '2026-11-29T00:00:00.000Z',
      'completedAt': completedAt,
      'verificationUrl': 'https://example.test/verify',
    };

final _product = Product.fromJson({
  'id': 'p1',
  'code': 'PL',
  'name': 'Personal Loan',
  'minAmountCentavos': '1000000',
  'maxAmountCentavos': '50000000',
  'minTenorMonths': 6,
  'maxTenorMonths': 36,
  'annualRateBps': 2400,
});

void main() {
  group('Wallet', () {
    test('parses balance and transactions', () {
      final w = Wallet.fromJson(_walletJson(tx: [
        {
          'id': 't1',
          'type': 'LOAN_DISBURSEMENT',
          'description': 'Loan disbursement · WB-76EBAC7F',
          'amountCentavos': '15000000',
          'reference': 'DSB-1',
          'at': '2026-11-02T00:00:00.000Z',
        }
      ]));
      expect(w.accountName, 'WhiteBank Savings');
      expect(last4(w.accountNumber), '3C4D');
      expect(formatCentavos(w.availableBalanceCentavos), '₱150,000.00');
      expect(w.simulated, isTrue);
      expect(w.transactions.single.type, 'LOAN_DISBURSEMENT');
      expect(w.transactions.single.amountCentavos, '15000000');
      expect(w.transactions.single.at.toUtc(), DateTime.utc(2026, 11, 2));
    });
    test('parses an empty wallet', () {
      final w = Wallet.fromJson(_walletJson(bal: '0'));
      expect(w.availableBalanceCentavos, '0');
      expect(w.transactions, isEmpty);
      final missing = Wallet.fromJson({'accountNumber': 'X'});
      expect(missing.availableBalanceCentavos, '0');
      expect(missing.transactions, isEmpty);
      expect(missing.simulated, isFalse);
    });
  });

  group('EkycCheck', () {
    test('parses a check', () {
      final c = EkycCheck.fromJson(_ekycJson('PASSED',
          completedAt: '2026-11-29T00:01:00.000Z', similarity: 92.5));
      expect(c.provider, 'TENCENT_EKYC');
      expect(c.simulated, isFalse);
      expect(c.faceMatchText, 'Face match 92.5%');
      expect(c.verificationUrl, 'https://example.test/verify');
      expect(c.isVerified(DateTime.utc(2026, 12, 1)), isTrue);
    });
    test('a PASSED check older than 90 days is not verified', () {
      final c = EkycCheck.fromJson(
          _ekycJson('PASSED', completedAt: '2026-01-01T00:00:00.000Z'));
      expect(c.isVerified(DateTime.utc(2026, 11, 30)), isFalse);
    });
    test('PENDING / FAILED are not verified; no similarity → no text', () {
      expect(EkycCheck.fromJson(_ekycJson('PENDING')).isVerified(), isFalse);
      final f = EkycCheck.fromJson(_ekycJson('FAILED', provider: 'SIMULATED_EKYC'));
      expect(f.failed, isTrue);
      expect(f.simulated, isTrue);
      expect(f.faceMatchText, isNull);
    });
    test('fromLatest treats a missing body as null', () {
      expect(EkycCheck.fromLatest(null), isNull);
      expect(EkycCheck.fromLatest(''), isNull);
      expect(EkycCheck.fromLatest(_ekycJson('PENDING'))?.pending, isTrue);
    });
    test('latestEkyc returns null for an empty 200 body', () async {
      for (final body in ['', '  ']) {
        final client = MockClient((r) async {
          expect(r.url.path, '/customer/ekyc/latest');
          return http.Response(body, 200);
        });
        expect(await Api(client: client).latestEkyc(), isNull);
      }
    });
    test('startEkyc surfaces a 503 message', () async {
      final client = MockClient(
          (r) async => http.Response('{"message":"eKYC is unavailable"}', 503));
      await expectLater(
          Api(client: client).startEkyc(),
          throwsA(isA<ApiException>()
              .having((e) => e.statusCode, 'status', 503)
              .having((e) => e.message, 'message', 'eKYC is unavailable')));
    });
  });

  group('Review identity gate', () {
    Future<void> pump(WidgetTester t, EkycCheck? c) => t.pumpWidget(_wrap(ReviewScreen(
        product: _product,
        amountCentavos: '5000000',
        tenorMonths: 12,
        purpose: 'Repairs',
        initialCheck: c,
        loadIdentity: false)));
    FilledButton submit(WidgetTester t) => t.widget<FilledButton>(
        find.ancestor(of: find.text('Submit request'), matching: find.byType(FilledButton)));
    Future<void> tickConsent(WidgetTester t) async {
      await t.ensureVisible(find.byKey(const Key('consent')));
      await t.tap(find.byKey(const Key('consent')));
      await t.pump();
    }

    testWidgets('disabled with consent but no identity check', (t) async {
      await pump(t, null);
      expect(find.text('Verify my identity'), findsOneWidget);
      expect(find.textContaining('ID scan and selfie'), findsOneWidget);
      await tickConsent(t);
      expect(submit(t).onPressed, isNull);
    });

    testWidgets('disabled while PENDING, shows the finished pill', (t) async {
      await pump(t, EkycCheck.fromJson(_ekycJson('PENDING')));
      expect(find.text('Waiting for verification to finish…'), findsOneWidget);
      expect(find.text("I've finished"), findsOneWidget);
      await tickConsent(t);
      expect(submit(t).onPressed, isNull);
    });

    testWidgets('FAILED shows the message and Try again', (t) async {
      await pump(t, EkycCheck.fromJson(_ekycJson('FAILED')));
      expect(find.text('Face did not match'), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
      expect(find.textContaining('Tencent Cloud eKYC'), findsOneWidget);
    });

    testWidgets('enabled only when PASSED and consent ticked', (t) async {
      final now = DateTime.now().toUtc().toIso8601String();
      await pump(t, EkycCheck.fromJson(_ekycJson('PASSED', completedAt: now, similarity: '92.5')));
      expect(find.text('Identity verified'), findsOneWidget);
      expect(find.text('Face match 92.5%'), findsOneWidget);
      expect(submit(t).onPressed, isNull);
      await tickConsent(t);
      expect(submit(t).onPressed, isNotNull);
    });
  });

  group('Home wallet', () {
    testWidgets('wallet card shows the formatted balance', (t) async {
      await t.pumpWidget(_wrap(Scaffold(body: WalletCard(Wallet.fromJson(_walletJson())))));
      expect(find.text('WhiteBank Savings *** 3C4D'), findsOneWidget);
      expect(find.text('Available Balance'), findsOneWidget);
      expect(find.text('₱150,000.00'), findsOneWidget);
      expect(find.text('Simulated account'), findsOneWidget);
    });
    testWidgets('transactions card lists credits or the empty state', (t) async {
      await t.pumpWidget(_wrap(const Scaffold(body: TransactionsCard([]))));
      expect(find.text('No transactions yet'), findsOneWidget);
      final w = Wallet.fromJson(_walletJson(tx: [
        {
          'id': 't1',
          'description': 'Loan disbursement · WB-1',
          'amountCentavos': '15000000',
          'at': '2026-11-02T00:00:00.000Z',
        }
      ]));
      await t.pumpWidget(_wrap(Scaffold(body: TransactionsCard(w.transactions))));
      expect(find.text('Loan disbursement · WB-1'), findsOneWidget);
      expect(find.text('+₱150,000.00'), findsOneWidget);
    });
  });

  testWidgets('Disbursement card names the wallet and offers View wallet', (t) async {
    var popped = false;
    final x = Disbursement.fromJson({
      'amountCentavos': '15000000',
      'reference': 'DSB-1',
      'destination': 'SIM-CASA-1A2B3C4D',
      'disbursedAt': '2026-11-02T00:00:00.000Z',
    });
    await t.pumpWidget(_wrap(Scaffold(
        body: SingleChildScrollView(
            child: DisbursementCard(x,
                walletAccountNumber: 'SIM-CASA-1A2B3C4D',
                onViewWallet: () => popped = true)))));
    expect(find.text('WhiteBank Savings •••• 3C4D'), findsOneWidget);
    await t.tap(find.text('View wallet'));
    expect(popped, isTrue);
  });
}
