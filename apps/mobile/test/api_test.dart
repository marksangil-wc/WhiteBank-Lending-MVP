import 'package:flutter_test/flutter_test.dart';
import 'package:whitebank_customer/api.dart';

void main() {
  group('parsePesosToCentavos', () {
    test('parses whole, comma and decimal amounts', () {
      expect(parsePesosToCentavos('150000'), BigInt.from(15000000));
      expect(parsePesosToCentavos('150,000.00'), BigInt.from(15000000));
      expect(parsePesosToCentavos(' 1,234.5 '), BigInt.from(123450));
      expect(parsePesosToCentavos('0.07'), BigInt.from(7));
      expect(parsePesosToCentavos('12.'), BigInt.from(1200));
    });
    test('rejects bad input', () {
      for (final s in ['', 'abc', '1.234', '-5', '1.2.3', '.5']) {
        expect(parsePesosToCentavos(s), isNull, reason: s);
      }
    });
    test('has no float rounding error', () {
      expect(parsePesosToCentavos('0.29'), BigInt.from(29));
      expect(parsePesosToCentavos('99999999999.99').toString(), '9999999999999');
    });
  });

  group('formatCentavos / formatBps', () {
    test('formats centavo strings', () {
      expect(formatCentavos('15000000'), '₱150,000.00');
      expect(formatCentavos('5'), '₱0.05');
      expect(formatCentavos('123456789'), '₱1,234,567.89');
      expect(formatCentavos('0'), '₱0.00');
    });
    test('formats basis points', () {
      expect(formatBps(2400), '24.00%');
      expect(formatBps(2682), '26.82%');
    });
  });

  group('models', () {
    test('ApplicationDetail parses a full body', () {
      final d = ApplicationDetail.fromJson({
        'id': 'a1',
        'reference': 'WB-0001',
        'productName': 'Personal Loan',
        'amountCentavos': '15000000',
        'tenorMonths': 12,
        'purpose': 'Home repair',
        'status': 'DISBURSED',
        'stage': 'DISBURSED',
        'stageLabel': 'Disbursed',
        'createdAt': '2026-11-01T00:00:00.000Z',
        'updatedAt': '2026-11-02T00:00:00.000Z',
        'stageDescription': 'Money sent.',
        'steps': [
          {'key': 'RECEIVED', 'label': 'Received', 'state': 'done'},
          {'key': 'DISBURSED', 'label': 'Disbursed', 'state': 'current'},
        ],
        'timeline': [
          {'at': '2026-11-01T00:00:00.000Z', 'stage': 'RECEIVED', 'label': 'Received'}
        ],
        'offer': {
          'principalCentavos': '15000000',
          'tenorMonths': 12,
          'annualRateBps': 2400,
          'effectiveAnnualRateBps': 2682,
          'instalmentCentavos': '1418398',
          'totalRepayableCentavos': '17020776',
          'signedAt': '2026-11-01T10:00:00.000Z',
        },
        'loanAccount': {'accountNumber': 'LN-1', 'bookedAt': '2026-11-02T00:00:00.000Z'},
        'disbursement': {
          'amountCentavos': '15000000',
          'reference': 'DSB-1',
          'destination': 'BDO ****1234',
          'disbursedAt': '2026-11-02T00:00:00.000Z',
        },
      });
      expect(d.summary.reference, 'WB-0001');
      expect(d.summary.tenorMonths, 12);
      expect(d.steps.map((s) => s.state), ['done', 'current']);
      expect(d.timeline.single.label, 'Received');
      expect(d.offer!.effectiveAnnualRateBps, 2682);
      expect(d.offer!.signedAt, isNotNull);
      expect(d.loanAccount!.accountNumber, 'LN-1');
      expect(d.disbursement!.destination, 'BDO ****1234');
    });

    test('ApplicationDetail handles null offer/account/disbursement', () {
      final d = ApplicationDetail.fromJson({
        'id': 'a2',
        'reference': 'WB-2',
        'amountCentavos': '100',
        'tenorMonths': 6,
        'stage': 'RECEIVED',
        'createdAt': '2026-11-01T00:00:00Z',
        'updatedAt': '2026-11-01T00:00:00Z',
        'steps': [],
        'timeline': [],
        'offer': null,
        'loanAccount': null,
        'disbursement': null,
      });
      expect(d.offer, isNull);
      expect(d.loanAccount, isNull);
      expect(d.disbursement, isNull);
    });

    test('Product parses', () {
      final p = Product.fromJson({
        'id': 'p1',
        'code': 'PL',
        'name': 'Personal Loan',
        'minAmountCentavos': '1000000',
        'maxAmountCentavos': '50000000',
        'minTenorMonths': 6,
        'maxTenorMonths': 36,
        'annualRateBps': 2400,
      });
      expect(p.maxAmountCentavos, '50000000');
      expect(p.maxTenorMonths, 36);
    });
  });

  test('ApiException.parseMessages handles string, list and non-JSON', () {
    expect(ApiException.parseMessages('{"statusCode":409,"message":"Taken"}', 409), ['Taken']);
    expect(ApiException.parseMessages('{"message":["a","b"]}', 400), ['a', 'b']);
    expect(ApiException.parseMessages('<html>', 502).single, contains('502'));
  });
}
