import 'package:flutter/material.dart';

import 'api.dart';
import 'screens/home.dart';
import 'screens/landing.dart';
import 'screens/sign_in.dart';
import 'theme.dart';

final api = Api();
final navigatorKey = GlobalKey<NavigatorState>();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await api.loadToken();
  api.onUnauthorized = () {
    navigatorKey.currentState?.pushAndRemoveUntil(
      MaterialPageRoute(builder: (_) => const SignInScreen()),
      (_) => false,
    );
  };
  runApp(const WhiteBankApp());
}

class WhiteBankApp extends StatelessWidget {
  const WhiteBankApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'WhiteBank Loans',
        debugShowCheckedModeBanner: false,
        navigatorKey: navigatorKey,
        theme: buildTheme(),
        home: api.signedIn ? const HomeScreen() : const LandingScreen(),
      );
}
