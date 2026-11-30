import 'package:flutter/material.dart';

import '../main.dart';
import '../theme.dart';
import 'common.dart';
import 'home.dart';
import 'register.dart';

/// White card on the wave page used by Login and Register.
class AuthCard extends StatelessWidget {
  const AuthCard({super.key, required this.title, required this.subtitle, required this.children});
  final String title, subtitle;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Align(alignment: Alignment.centerLeft, child: Logomark(width: 48)),
            const SizedBox(height: 16),
            Semantics(
              header: true,
              child: Text(title,
                  style: const TextStyle(
                      fontSize: 22, fontWeight: FontWeight.w600, color: Brand.base100)),
            ),
            const SizedBox(height: 8),
            Text(subtitle, style: const TextStyle(fontSize: 14, color: Brand.base100)),
            const SizedBox(height: 16),
            ...children,
          ]),
        ),
      );
}

/// Lavender "Don't have an account yet? Register" style pill at the bottom.
class BottomLinkPill extends StatelessWidget {
  const BottomLinkPill({super.key, required this.lead, required this.action, this.onPressed});
  final String lead, action;
  final VoidCallback? onPressed;
  @override
  Widget build(BuildContext context) => TextButton(
        style: TextButton.styleFrom(
          backgroundColor: Brand.lavender,
          foregroundColor: Brand.inkDark,
          minimumSize: const Size(48, 48),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
        onPressed: onPressed,
        child: Text('$lead $action', textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 15)),
      );
}

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key});
  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  bool _hide = true;
  String? _error;

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await api.signIn(_email.text.trim(), _password.text);
      if (!mounted) return;
      Navigator.of(context).pushAndRemoveUntil(
          MaterialPageRoute(builder: (_) => const HomeScreen()), (_) => false);
    } catch (e) {
      setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: wbAppBar(context, 'Login',
            showLeading: Navigator.of(context).canPop()),
        body: WavePage(
          child: Column(children: [
            const WakingBanner(),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(20),
                child: Form(
                  key: _form,
                  child: AuthCard(
                    title: 'Welcome Back!',
                    subtitle: 'Log in to your account',
                    children: [
                      TextFormField(
                        controller: _email,
                        keyboardType: TextInputType.emailAddress,
                        autofillHints: const [AutofillHints.email],
                        decoration: InputDecoration(label: requiredLabel('Email')),
                        validator: (v) => (v == null || !v.contains('@'))
                            ? 'Enter your email address'
                            : null,
                      ),
                      const SizedBox(height: 16),
                      TextFormField(
                        controller: _password,
                        obscureText: _hide,
                        autofillHints: const [AutofillHints.password],
                        decoration: InputDecoration(
                          label: requiredLabel('Password'),
                          suffixIcon: IconButton(
                            tooltip: _hide ? 'Show password' : 'Hide password',
                            icon: Icon(_hide
                                ? Icons.visibility_off_outlined
                                : Icons.visibility_outlined),
                            onPressed: () => setState(() => _hide = !_hide),
                          ),
                        ),
                        validator: (v) =>
                            (v == null || v.isEmpty) ? 'Enter your password' : null,
                        onFieldSubmitted: (_) => _submit(),
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: 12),
                        ErrorBox(_error!),
                      ],
                      const SizedBox(height: 24),
                      PrimaryPill(label: 'Continue', busy: _busy, onPressed: _submit),
                    ],
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
              child: SafeArea(
                top: false,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  BottomLinkPill(
                    lead: "Don't have an account yet?",
                    action: 'Register',
                    onPressed: _busy
                        ? null
                        : () => Navigator.of(context).push(MaterialPageRoute(
                            builder: (_) => const RegisterScreen())),
                  ),
                  const SizedBox(height: 8),
                  const Text('Demo · simulated services',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12, color: Brand.base80)),
                ]),
              ),
            ),
          ]),
        ),
      );
}
