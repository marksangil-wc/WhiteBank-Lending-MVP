import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:whitebank_customer/api.dart';
import 'package:whitebank_customer/screens/detail.dart';
import 'package:whitebank_customer/screens/home.dart';
import 'package:whitebank_customer/screens/review.dart';
import 'package:whitebank_customer/theme.dart';

Widget _wrap(Widget w) => MaterialApp(theme: buildTheme(), home: w);

Map<String, dynamic> _detailJson({Map<String, dynamic>? disbursement}) => {
      'id': 'a1',
      'reference': 'WB-0001',
      'productName': 'Personal Loan',
      'amountCentavos': '15000000',
      'tenorMonths': 12,
      'purpose': 'Home repair',
      'stage': disbursement == null ? 'CHECKING' : 'DISBURSED',
      'stageLabel': disbursement == null ? 'Checking' : 'Disbursed',
      'createdAt': '2026-11-01T00:00:00.000Z',
      'updatedAt': '2026-11-02T00:00:00.000Z',
      'steps': [
        {'key': 'RECEIVED', 'label': 'Received', 'state': 'done'},
        {'key': 'CHECKING', 'label': 'Checking', 'state': 'current'},
      ],
      'timeline': [
        {'at': '2026-11-01T00:00:00.000Z', 'stage': 'RECEIVED', 'label': 'Received'}
      ],
      'offer': null,
      'loanAccount': null,
      'disbursement': disbursement,
    };

void main() {
  group('stageProgressIndex', () {
    test('maps each stage to its tracker step', () {
      const expected = {
        'RECEIVED': 0,
        'CHECKING': 1,
        'UNDER_REVIEW': 2,
        'DOCUMENTS_NEEDED': 2,
        'APPROVED': 3,
        'OFFER_SIGNED': 4,
        'PREPARING_LOAN': 5,
        'DISBURSED': 6,
      };
      expected.forEach((stage, i) => expect(stageProgressIndex(stage), i, reason: stage));
    });
    test('stopped or unknown stages have no index', () {
      expect(stageProgressIndex('NOT_APPROVED'), isNull);
      expect(stageProgressIndex('WITHDRAWN'), isNull);
      expect(stageProgressIndex('SOMETHING_ELSE'), isNull);
    });
    testWidgets('progress bar fills segments up to the index', (t) async {
      await t.pumpWidget(_wrap(const Scaffold(body: StageProgressBar(index: 2))));
      expect(find.byKey(const ValueKey('seg-2-on')), findsOneWidget);
      expect(find.byKey(const ValueKey('seg-3-off')), findsOneWidget);
      await t.pumpWidget(_wrap(const Scaffold(body: StageProgressBar(index: null))));
      expect(find.byKey(const ValueKey('seg-0-off')), findsOneWidget);
    });
  });

  testWidgets('Review: Submit is disabled until identity is verified and consent ticked',
      (t) async {
    final product = Product.fromJson({
      'id': 'p1',
      'code': 'PL',
      'name': 'Personal Loan',
      'minAmountCentavos': '1000000',
      'maxAmountCentavos': '50000000',
      'minTenorMonths': 6,
      'maxTenorMonths': 36,
      'annualRateBps': 2400,
    });
    await t.pumpWidget(_wrap(ReviewScreen(
        product: product,
        amountCentavos: '5000000',
        tenorMonths: 12,
        purpose: 'Repairs',
        loadIdentity: false,
        initialCheck: EkycCheck.fromJson({
          'id': 'k1',
          'provider': 'SIMULATED_EKYC',
          'status': 'PASSED',
          'createdAt': DateTime.now().toUtc().toIso8601String(),
          'completedAt': DateTime.now().toUtc().toIso8601String(),
        }))));
    FilledButton submit() => t.widget<FilledButton>(
        find.ancestor(of: find.text('Submit request'), matching: find.byType(FilledButton)));
    expect(find.text('₱50,000.00'), findsOneWidget);
    expect(submit().onPressed, isNull);
    await t.ensureVisible(find.byKey(const Key('consent')));
    await t.tap(find.byKey(const Key('consent')));
    await t.pump();
    expect(submit().onPressed, isNotNull);
  });

  group('LoanDetailsBody', () {
    Future<void> pump(WidgetTester t, ApplicationDetail d) => t.pumpWidget(
        _wrap(Scaffold(body: SingleChildScrollView(child: LoanDetailsBody(d)))));

    testWidgets('hides the Disbursement card when not disbursed', (t) async {
      await pump(t, ApplicationDetail.fromJson(_detailJson()));
      expect(find.byType(DisbursementCard), findsNothing);
      expect(find.text('Loan Amount'), findsOneWidget);
    });

    testWidgets('shows the Disbursement card when disbursed', (t) async {
      await pump(
          t,
          ApplicationDetail.fromJson(_detailJson(disbursement: {
            'amountCentavos': '15000000',
            'reference': 'DSB-1',
            'destination': 'BDO ****1234',
            'disbursedAt': '2026-11-02T00:00:00.000Z',
          })));
      expect(find.byType(DisbursementCard), findsOneWidget);
      expect(find.text('DSB-1'), findsOneWidget);
      expect(find.text('BDO ****1234'), findsOneWidget);
    });
  });
}
