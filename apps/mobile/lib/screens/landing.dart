import 'package:flutter/material.dart';

import '../theme.dart';
import 'common.dart';
import 'register.dart';
import 'sign_in.dart';

/// Welcome screen: hero photo, headline, Password Login and Register.
class LandingScreen extends StatelessWidget {
  const LandingScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        body: WavePage(child: SafeArea(
          child: LayoutBuilder(
            builder: (context, c) => SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: c.maxHeight - 32),
                child: IntrinsicHeight(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(24),
                      // Capped so the login button stays on screen on shorter phones.
                      child: SizedBox(
                        height: (c.maxWidth - 40).clamp(0, c.maxHeight * 0.33).toDouble(),
                        child: Image.asset('assets/hero.png',
                            fit: BoxFit.cover, excludeFromSemantics: true),
                      ),
                    ),
                    const SizedBox(height: 20),
                    const Align(alignment: Alignment.centerLeft, child: Logomark(width: 56)),
                    const SizedBox(height: 12),
                    Semantics(
                      header: true,
                      child: const Text('Borrow better\nwith WhiteBank.',
                          style: TextStyle(
                              fontSize: 30,
                              height: 1.15,
                              fontWeight: FontWeight.w700,
                              color: Brand.base100)),
                    ),
                    const SizedBox(height: 8),
                    const Text('Request a personal loan and follow it to disbursement.',
                        style: TextStyle(fontSize: 15, color: Brand.base80)),
                    const Spacer(),
                    const SizedBox(height: 24),
                    FilledButton(
                      style: FilledButton.styleFrom(
                          backgroundColor: Brand.ink,
                          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12)),
                      onPressed: () => Navigator.of(context).push(
                          MaterialPageRoute(builder: (_) => const SignInScreen())),
                      child: const Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                        Flexible(child: Text('Password Login')),
                        SizedBox(width: 8),
                        Icon(Icons.arrow_forward, size: 20),
                      ]),
                    ),
                    const SizedBox(height: 8),
                    TextButton(
                      style: TextButton.styleFrom(
                          minimumSize: const Size(48, 48), foregroundColor: Brand.inkDark),
                      onPressed: () => Navigator.of(context).push(
                          MaterialPageRoute(builder: (_) => const RegisterScreen())),
                      child: const Text.rich(TextSpan(children: [
                        TextSpan(text: "Don't have an account yet? "),
                        TextSpan(
                            text: 'Register',
                            style: TextStyle(fontWeight: FontWeight.w700)),
                      ])),
                    ),
                    const SizedBox(height: 4),
                    const Text('Demo · simulated services',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 12, color: Brand.base80)),
                  ]),
                ),
              ),
            ),
          ),
        ),
      ));
}
