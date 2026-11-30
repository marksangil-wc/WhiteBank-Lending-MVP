import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../api.dart';
import '../main.dart';
import '../theme.dart';
import 'common.dart';
import 'sign_in.dart';
import 'success.dart';

const demoProfiles = ['prime', 'thin-file', 'high-dti', 'income-mismatch', 'sanctions-hit'];

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});
  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _dob = TextEditingController();
  final _employer = TextEditingController();
  final _months = TextEditingController();
  final _income = TextEditingController();
  DateTime? _dobValue;
  String _demoProfile = 'prime';
  bool _busy = false;
  String? _error;

  String? _req(String? v, String what) =>
      (v == null || v.trim().isEmpty) ? 'Enter $what' : null;

  Future<void> _pickDob() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _dobValue ?? DateTime(now.year - 30),
      firstDate: DateTime(1900),
      lastDate: now,
      helpText: 'Date of birth',
    );
    if (picked != null) {
      setState(() {
        _dobValue = picked;
        _dob.text = DateFormat('d MMM yyyy').format(picked);
      });
    }
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await api.register(
        email: _email.text.trim(),
        password: _password.text,
        fullName: _name.text.trim(),
        dateOfBirth: DateFormat('yyyy-MM-dd').format(_dobValue!),
        monthlyIncomeCentavos: parsePesosToCentavos(_income.text)!.toString(),
        employer: _employer.text.trim(),
        employmentMonths: int.parse(_months.text.trim()),
        demoProfile: _demoProfile,
      );
      if (!mounted) return;
      Navigator.of(context).pushAndRemoveUntil(
          MaterialPageRoute(
              builder: (_) => const SuccessScreen(
                  message: 'You have successfully created your account')),
          (_) => false);
    } catch (e) {
      setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 16);
    return Scaffold(
      appBar: wbAppBar(context, 'Register'),
      body: WavePage(
        child: Column(children: [
        const WakingBanner(),
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: Form(
              key: _form,
              child: AuthCard(
                title: 'Create your account',
                subtitle: 'Tell us about you to request a loan',
                children: [
                TextFormField(
                  controller: _name,
                  textCapitalization: TextCapitalization.words,
                  decoration: InputDecoration(label: requiredLabel('Full name')),
                  validator: (v) => _req(v, 'your full name'),
                ),
                gap,
                TextFormField(
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  decoration: InputDecoration(label: requiredLabel('Email')),
                  validator: (v) => (v == null ||
                          !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(v.trim()))
                      ? 'Enter a valid email address'
                      : null,
                ),
                gap,
                TextFormField(
                  controller: _password,
                  obscureText: true,
                  decoration: InputDecoration(
                      label: requiredLabel('Password'),
                      helperText: '8 to 72 characters'),
                  validator: (v) => (v == null || v.length < 8 || v.length > 72)
                      ? 'Password must be 8 to 72 characters'
                      : null,
                ),
                gap,
                TextFormField(
                  controller: _dob,
                  readOnly: true,
                  onTap: _pickDob,
                  decoration: InputDecoration(
                    label: requiredLabel('Date of birth'),
                    suffixIcon: IconButton(
                      tooltip: 'Pick date of birth',
                      icon: const Icon(Icons.calendar_today),
                      onPressed: _pickDob,
                    ),
                  ),
                  validator: (_) =>
                      _dobValue == null ? 'Pick your date of birth' : null,
                ),
                gap,
                TextFormField(
                  controller: _employer,
                  decoration: InputDecoration(label: requiredLabel('Employer')),
                  validator: (v) => _req(v, 'your employer'),
                ),
                gap,
                TextFormField(
                  controller: _months,
                  keyboardType: TextInputType.number,
                  decoration:
                      InputDecoration(label: requiredLabel('Months employed')),
                  validator: (v) {
                    final n = int.tryParse(v?.trim() ?? '');
                    return (n == null || n < 0 || n > 600)
                        ? 'Enter a whole number from 0 to 600'
                        : null;
                  },
                ),
                gap,
                TextFormField(
                  controller: _income,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(
                      label: requiredLabel('Monthly income (₱)'), prefixText: '₱ '),
                  validator: (v) {
                    final c = parsePesosToCentavos(v ?? '');
                    return (c == null || c <= BigInt.zero)
                        ? 'Enter an amount, e.g. 45,000.00'
                        : null;
                  },
                ),
                gap,
                Container(
                  decoration: BoxDecoration(
                      color: Brand.lavender, borderRadius: BorderRadius.circular(8)),
                  child: ExpansionTile(
                    title: const Text('Demo options'),
                    shape: const Border(),
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                        child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              DropdownButtonFormField<String>(
                                initialValue: _demoProfile,
                                decoration: const InputDecoration(
                                    labelText: 'Credit bureau profile'),
                                items: [
                                  for (final p in demoProfiles)
                                    DropdownMenuItem(value: p, child: Text(p))
                                ],
                                onChanged: (v) =>
                                    setState(() => _demoProfile = v ?? 'prime'),
                              ),
                              const SizedBox(height: 6),
                              const Text(
                                  'Simulated credit bureau profile — demo only',
                                  style: TextStyle(
                                      fontSize: 12, color: Brand.base80)),
                            ]),
                      ),
                    ],
                  ),
                ),
                if (_error != null) ...[gap, ErrorBox(_error!)],
                const SizedBox(height: 20),
                PrimaryPill(label: 'Create account', busy: _busy, onPressed: _submit),
              ]),
            ),
          ),
        ),
      ]),
      ),
    );
  }
}
