import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:intl/intl.dart';

// ---------------------------------------------------------------- money

/// Parses a peso amount typed by the user ("150,000.5") into integer centavos.
/// Returns null when the input is not a valid non-negative amount with at most
/// two decimals. Uses only string/int arithmetic.
BigInt? parsePesosToCentavos(String input) {
  final s = input.trim().replaceAll(',', '').replaceAll('₱', '').trim();
  final m = RegExp(r'^(\d+)(?:\.(\d{0,2}))?$').firstMatch(s);
  if (m == null) return null;
  final whole = BigInt.parse(m.group(1)!);
  final frac = (m.group(2) ?? '').padRight(2, '0');
  return whole * BigInt.from(100) + BigInt.parse(frac);
}

final _groupFmt = NumberFormat.decimalPattern('en_PH');

/// Formats centavos ("15000000") as "₱150,000.00".
String formatCentavos(String centavos) {
  var v = BigInt.tryParse(centavos.trim()) ?? BigInt.zero;
  final neg = v.isNegative;
  if (neg) v = -v;
  final whole = v ~/ BigInt.from(100);
  final frac = (v % BigInt.from(100)).toString().padLeft(2, '0');
  final wholeStr = whole.isValidInt
      ? _groupFmt.format(whole.toInt())
      : whole.toString();
  return '${neg ? '-' : ''}₱$wholeStr.$frac';
}

/// Formats basis points (2400) as "24.00%".
String formatBps(int bps) =>
    '${bps ~/ 100}.${(bps % 100).toString().padLeft(2, '0')}%';

String formatDate(DateTime d) => DateFormat('d MMM yyyy').format(d.toLocal());
String formatDateTime(DateTime d) =>
    DateFormat('d MMM yyyy, h:mm a').format(d.toLocal());

// ---------------------------------------------------------------- models

String _s(dynamic v) => v?.toString() ?? '';
int _i(dynamic v) => v is int ? v : int.tryParse(_s(v)) ?? 0;
DateTime _d(dynamic v) => DateTime.tryParse(_s(v)) ?? DateTime.now();
DateTime? _dn(dynamic v) => v == null ? null : DateTime.tryParse(_s(v));

class Customer {
  Customer({required this.id, required this.email, required this.fullName});
  final String id, email, fullName;
  factory Customer.fromJson(Map<String, dynamic> j) =>
      Customer(id: _s(j['id']), email: _s(j['email']), fullName: _s(j['fullName']));
}

class Product {
  Product({
    required this.id,
    required this.code,
    required this.name,
    required this.minAmountCentavos,
    required this.maxAmountCentavos,
    required this.minTenorMonths,
    required this.maxTenorMonths,
    required this.annualRateBps,
  });
  final String id, code, name, minAmountCentavos, maxAmountCentavos;
  final int minTenorMonths, maxTenorMonths, annualRateBps;
  factory Product.fromJson(Map<String, dynamic> j) => Product(
        id: _s(j['id']),
        code: _s(j['code']),
        name: _s(j['name']),
        minAmountCentavos: _s(j['minAmountCentavos']),
        maxAmountCentavos: _s(j['maxAmountCentavos']),
        minTenorMonths: _i(j['minTenorMonths']),
        maxTenorMonths: _i(j['maxTenorMonths']),
        annualRateBps: _i(j['annualRateBps']),
      );
}

class ApplicationSummary {
  ApplicationSummary.fromJson(Map<String, dynamic> j)
      : id = _s(j['id']),
        reference = _s(j['reference']),
        productName = _s(j['productName']),
        amountCentavos = _s(j['amountCentavos']),
        tenorMonths = _i(j['tenorMonths']),
        purpose = _s(j['purpose']),
        status = _s(j['status']),
        stage = _s(j['stage']),
        stageLabel = _s(j['stageLabel']),
        createdAt = _d(j['createdAt']),
        updatedAt = _d(j['updatedAt']);
  final String id, reference, productName, amountCentavos, purpose, status;
  final String stage, stageLabel;
  final int tenorMonths;
  final DateTime createdAt, updatedAt;
}

class ProgressStep {
  ProgressStep(this.key, this.label, this.state);
  final String key, label, state; // done | current | todo | stopped
}

class TimelineEntry {
  TimelineEntry(this.at, this.stage, this.label);
  final DateTime at;
  final String stage, label;
}

class Offer {
  Offer.fromJson(Map<String, dynamic> j)
      : principalCentavos = _s(j['principalCentavos']),
        tenorMonths = _i(j['tenorMonths']),
        annualRateBps = _i(j['annualRateBps']),
        effectiveAnnualRateBps = _i(j['effectiveAnnualRateBps']),
        instalmentCentavos = _s(j['instalmentCentavos']),
        totalRepayableCentavos = _s(j['totalRepayableCentavos']),
        signedAt = _dn(j['signedAt']);
  final String principalCentavos, instalmentCentavos, totalRepayableCentavos;
  final int tenorMonths, annualRateBps, effectiveAnnualRateBps;
  final DateTime? signedAt;
}

class LoanAccount {
  LoanAccount.fromJson(Map<String, dynamic> j)
      : accountNumber = _s(j['accountNumber']),
        bookedAt = _dn(j['bookedAt']);
  final String accountNumber;
  final DateTime? bookedAt;
}

class Disbursement {
  Disbursement.fromJson(Map<String, dynamic> j)
      : amountCentavos = _s(j['amountCentavos']),
        reference = _s(j['reference']),
        destination = _s(j['destination']),
        disbursedAt = _dn(j['disbursedAt']);
  final String amountCentavos, reference, destination;
  final DateTime? disbursedAt;
}

class ApplicationDetail {
  ApplicationDetail.fromJson(Map<String, dynamic> j)
      : summary = ApplicationSummary.fromJson(j),
        stageDescription = _s(j['stageDescription']),
        steps = [
          for (final s in (j['steps'] as List? ?? const []))
            ProgressStep(_s(s['key']), _s(s['label']), _s(s['state']))
        ],
        timeline = [
          for (final t in (j['timeline'] as List? ?? const []))
            TimelineEntry(_d(t['at']), _s(t['stage']), _s(t['label']))
        ],
        offer = j['offer'] is Map<String, dynamic> ? Offer.fromJson(j['offer']) : null,
        loanAccount = j['loanAccount'] is Map<String, dynamic>
            ? LoanAccount.fromJson(j['loanAccount'])
            : null,
        disbursement = j['disbursement'] is Map<String, dynamic>
            ? Disbursement.fromJson(j['disbursement'])
            : null;
  final ApplicationSummary summary;
  final String stageDescription;
  final List<ProgressStep> steps;
  final List<TimelineEntry> timeline;
  final Offer? offer;
  final LoanAccount? loanAccount;
  final Disbursement? disbursement;
}

class WalletTransaction {
  WalletTransaction.fromJson(Map<String, dynamic> j)
      : id = _s(j['id']),
        type = _s(j['type']),
        description = _s(j['description']),
        amountCentavos = _s(j['amountCentavos']),
        reference = _s(j['reference']),
        at = _d(j['at']);
  final String id, type, description, amountCentavos, reference;
  final DateTime at;
}

/// Last four characters of an account number ("SIM-CASA-1A2B3C4D" → "3C4D").
String last4(String s) => s.length > 4 ? s.substring(s.length - 4) : s;

/// The borrower's (simulated) savings account that loans are paid out to.
class Wallet {
  Wallet.fromJson(Map<String, dynamic> j)
      : accountName = _s(j['accountName']),
        accountNumber = _s(j['accountNumber']),
        availableBalanceCentavos =
            _s(j['availableBalanceCentavos']).isEmpty ? '0' : _s(j['availableBalanceCentavos']),
        simulated = j['simulated'] == true,
        transactions = [
          for (final t in (j['transactions'] as List? ?? const []))
            WalletTransaction.fromJson(t as Map<String, dynamic>)
        ];
  final String accountName, accountNumber, availableBalanceCentavos;
  final bool simulated;
  final List<WalletTransaction> transactions;
}

/// An identity verification (eKYC) check.
class EkycCheck {
  EkycCheck.fromJson(Map<String, dynamic> j)
      : id = _s(j['id']),
        provider = _s(j['provider']),
        status = _s(j['status']),
        message = _s(j['message']),
        similarity = j['similarity'] == null ? null : _s(j['similarity']),
        documentPassed = j['documentPassed'] is bool ? j['documentPassed'] as bool : null,
        attempts = _i(j['attempts']),
        createdAt = _d(j['createdAt']),
        completedAt = _dn(j['completedAt']),
        verificationUrl =
            _s(j['verificationUrl']).isEmpty ? null : _s(j['verificationUrl']);
  final String id, provider, status, message;
  final String? similarity, verificationUrl;
  final bool? documentPassed;
  final int attempts;
  final DateTime createdAt;
  final DateTime? completedAt;

  bool get simulated => provider == 'SIMULATED_EKYC';
  bool get pending => status == 'PENDING';
  bool get failed => status == 'FAILED';

  /// PASSED and completed within the last 90 days (what the API requires).
  bool isVerified([DateTime? now]) {
    if (status != 'PASSED') return false;
    final done = completedAt ?? createdAt;
    return (now ?? DateTime.now()).difference(done) <= const Duration(days: 90);
  }

  /// "92.5" → "Face match 92.5%", null when no similarity was returned.
  String? get faceMatchText {
    final s = similarity?.trim();
    if (s == null || s.isEmpty) return null;
    return 'Face match $s%';
  }

  /// Parses GET /customer/ekyc/latest: an empty body means "never started".
  static EkycCheck? fromLatest(dynamic body) {
    if (body is Map<String, dynamic>) return EkycCheck.fromJson(body);
    return null;
  }
}

// ---------------------------------------------------------------- client

class ApiException implements Exception {
  ApiException(this.statusCode, this.messages);
  final int statusCode;
  final List<String> messages;
  String get message => messages.join('\n');
  @override
  String toString() => message;

  /// Extracts {"message": string | string[]} from an error body.
  static List<String> parseMessages(String body, int status) {
    try {
      final j = jsonDecode(body);
      final m = j is Map ? j['message'] : null;
      if (m is String && m.isNotEmpty) return [m];
      if (m is List && m.isNotEmpty) return m.map((e) => e.toString()).toList();
    } catch (_) {
      // Not JSON: fall through to a generic message.
    }
    return ['Something went wrong (HTTP $status). Please try again.'];
  }
}

class UnauthorizedException extends ApiException {
  UnauthorizedException(List<String> m) : super(401, m);
}

class Api {
  Api({http.Client? client, FlutterSecureStorage? storage})
      : _http = client ?? http.Client(),
        _storage = storage ?? const FlutterSecureStorage();

  static const baseUrl = String.fromEnvironment('API_URL',
      defaultValue: 'https://whitebank-lending-mvp.onrender.com');
  static const _tokenKey = 'auth_token';

  final http.Client _http;
  final FlutterSecureStorage _storage;
  String? _token;

  /// Called on a 401 from an authenticated call, after the token is cleared.
  void Function()? onUnauthorized;

  /// True while a request has taken longer than a few seconds (server waking).
  final waking = StreamController<bool>.broadcast();

  bool get signedIn => _token != null;

  Future<void> loadToken() async {
    try {
      _token = await _storage.read(key: _tokenKey);
    } catch (_) {
      _token = null; // Unreadable keychain: just sign in again.
    }
  }

  Future<void> _saveToken(String t) async {
    _token = t;
    await _storage.write(key: _tokenKey, value: t);
  }

  Future<void> signOut() async {
    _token = null;
    await _storage.delete(key: _tokenKey);
  }

  Future<dynamic> _send(String method, String path,
      {Object? body, bool auth = true}) async {
    final uri = Uri.parse('$baseUrl$path');
    final headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      if (auth && _token != null) 'Authorization': 'Bearer $_token',
    };
    final slow = Timer(const Duration(seconds: 4), () => waking.add(true));
    http.Response res;
    try {
      final req = http.Request(method, uri)..headers.addAll(headers);
      if (body != null) req.body = jsonEncode(body);
      res = await http.Response.fromStream(
          await _http.send(req).timeout(const Duration(seconds: 60)));
    } on TimeoutException {
      throw ApiException(0, ['The server took too long to respond. Please try again.']);
    } catch (e) {
      if (e is ApiException) rethrow;
      throw ApiException(0, ['Could not reach the server. Check your connection.']);
    } finally {
      slow.cancel();
      waking.add(false);
    }
    if (res.statusCode >= 200 && res.statusCode < 300) {
      return res.body.trim().isEmpty ? null : jsonDecode(res.body);
    }
    final msgs = ApiException.parseMessages(res.body, res.statusCode);
    if (res.statusCode == 401 && auth) {
      await signOut();
      onUnauthorized?.call();
      throw UnauthorizedException(msgs);
    }
    throw ApiException(res.statusCode, msgs);
  }

  Future<Customer> _auth(String path, Map<String, dynamic> body) async {
    final j = await _send('POST', path, body: body, auth: false) as Map<String, dynamic>;
    await _saveToken(_s(j['token']));
    return Customer.fromJson(j['customer'] as Map<String, dynamic>);
  }

  Future<Customer> register({
    required String email,
    required String password,
    required String fullName,
    required String dateOfBirth,
    required String monthlyIncomeCentavos,
    required String employer,
    required int employmentMonths,
    String? demoProfile,
  }) =>
      _auth('/customer/register', {
        'email': email,
        'password': password,
        'fullName': fullName,
        'dateOfBirth': dateOfBirth,
        'monthlyIncomeCentavos': monthlyIncomeCentavos,
        'employer': employer,
        'employmentMonths': employmentMonths,
        'demoProfile': ?demoProfile,
      });

  Future<Customer> signIn(String email, String password) =>
      _auth('/customer/sign-in', {'email': email, 'password': password});

  Future<Customer> me() async =>
      Customer.fromJson(await _send('GET', '/customer/me') as Map<String, dynamic>);

  Future<List<Product>> products() async => [
        for (final p in await _send('GET', '/customer/products') as List)
          Product.fromJson(p as Map<String, dynamic>)
      ];

  Future<List<ApplicationSummary>> applications() async => [
        for (final a in await _send('GET', '/customer/applications') as List)
          ApplicationSummary.fromJson(a as Map<String, dynamic>)
      ];

  Future<ApplicationDetail> application(String id) async => ApplicationDetail.fromJson(
      await _send('GET', '/customer/applications/${Uri.encodeComponent(id)}')
          as Map<String, dynamic>);

  Future<ApplicationSummary> createApplication({
    required String productId,
    required String amountCentavos,
    required int tenorMonths,
    required String purpose,
  }) async =>
      ApplicationSummary.fromJson(await _send('POST', '/customer/applications', body: {
        'productId': productId,
        'amountCentavos': amountCentavos,
        'tenorMonths': tenorMonths,
        'purpose': purpose,
        'consent': true,
      }) as Map<String, dynamic>);

  Future<Wallet> wallet() async =>
      Wallet.fromJson(await _send('GET', '/customer/wallet') as Map<String, dynamic>);

  /// Starts an identity check; open [EkycCheck.verificationUrl] next.
  Future<EkycCheck> startEkyc() async =>
      EkycCheck.fromJson(await _send('POST', '/customer/ekyc') as Map<String, dynamic>);

  /// The latest check, or null when the borrower has never started one.
  Future<EkycCheck?> latestEkyc() async =>
      EkycCheck.fromLatest(await _send('GET', '/customer/ekyc/latest'));

  /// One check; a PENDING check is refreshed from the provider by the API.
  Future<EkycCheck> ekyc(String id) async => EkycCheck.fromJson(
      await _send('GET', '/customer/ekyc/${Uri.encodeComponent(id)}')
          as Map<String, dynamic>);
}
