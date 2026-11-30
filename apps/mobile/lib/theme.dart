import 'package:flutter/material.dart';

class Brand {
  static const ink = Color(0xFF2D2D3D);
  static const inkDark = Color(0xFF1E1E29);
  static const gold = Color(0xFFD88728);
  static const page = Color(0xFFF5F5F9);
  static const green = Color(0xFF2E7D5B);
  static const red = Color(0xFFB23138);
  static const blue = Color(0xFF435289);
  static const border = Color(0xFFE3E3EA);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Brand.ink,
    primary: Brand.ink,
    secondary: Brand.gold,
    error: Brand.red,
    surface: Colors.white,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: Brand.page,
    materialTapTargetSize: MaterialTapTargetSize.padded,
    appBarTheme: const AppBarTheme(
      backgroundColor: Brand.inkDark,
      foregroundColor: Colors.white,
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: Brand.border),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Brand.ink,
        minimumSize: const Size(48, 48),
      ),
    ),
    inputDecorationTheme: const InputDecorationTheme(
      border: OutlineInputBorder(),
      filled: true,
      fillColor: Colors.white,
    ),
  );
}

/// Colour for a stage chip: green good, red bad, gold needs action, blue in progress.
Color stageColor(String stage) {
  switch (stage) {
    case 'APPROVED':
    case 'OFFER_SIGNED':
    case 'DISBURSED':
      return Brand.green;
    case 'NOT_APPROVED':
    case 'WITHDRAWN':
      return Brand.red;
    case 'DOCUMENTS_NEEDED':
      return Brand.gold;
    default:
      return Brand.blue;
  }
}

class StageChip extends StatelessWidget {
  const StageChip({super.key, required this.stage, required this.label});
  final String stage;
  final String label;

  @override
  Widget build(BuildContext context) {
    final c = stageColor(stage);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: c.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: c.withValues(alpha: 0.4)),
      ),
      child: Text(label,
          style: TextStyle(color: c, fontWeight: FontWeight.w600, fontSize: 12)),
    );
  }
}

/// Label followed by a red " *" for required fields.
Widget requiredLabel(String text) => Text.rich(TextSpan(children: [
      TextSpan(text: '$text '),
      const TextSpan(text: '*', style: TextStyle(color: Brand.red)),
    ]));
