import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/semantics.dart' show SemanticsBinding;
import 'package:flutter/material.dart';

import 'api.dart';
import 'screens/home.dart';
import 'screens/landing.dart';
import 'screens/sign_in.dart';
import 'theme.dart';

final api = Api();
final navigatorKey = GlobalKey<NavigatorState>();

/// Lets screens (Home) know when they are shown again, so they can reload.
final routeObserver = RouteObserver<ModalRoute<void>>();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // In a browser, keep the accessibility tree on so screen readers (and scripted demos) can reach every control.
  if (kIsWeb) SemanticsBinding.instance.ensureSemantics();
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
        navigatorObservers: [routeObserver],
        theme: buildTheme(),
        home: api.signedIn ? const HomeScreen() : const LandingScreen(),
      );
}
