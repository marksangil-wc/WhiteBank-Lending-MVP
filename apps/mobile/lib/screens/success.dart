import 'package:flutter/material.dart';

import '../theme.dart';
import 'common.dart';
import 'home.dart';

/// "Congratulations!" screen shown after registering.
class SuccessScreen extends StatelessWidget {
  const SuccessScreen({super.key, required this.message});
  final String message;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: WavePage(
          child: SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Expanded(
                  child: Center(
                    child: SingleChildScrollView(
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        const Logomark(width: 96),
                        const SizedBox(height: 24),
                        Semantics(
                          header: true,
                          child: const Text('Congratulations!',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                  fontSize: 28,
                                  fontWeight: FontWeight.w700,
                                  color: Brand.base100)),
                        ),
                        const SizedBox(height: 8),
                        Text(message,
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 15, color: Brand.base100)),
                      ]),
                    ),
                  ),
                ),
                PrimaryPill(
                  label: 'Get Started',
                  onPressed: () => Navigator.of(context).pushAndRemoveUntil(
                      MaterialPageRoute(builder: (_) => const HomeScreen()), (_) => false),
                ),
              ]),
            ),
          ),
        ),
      );
}
