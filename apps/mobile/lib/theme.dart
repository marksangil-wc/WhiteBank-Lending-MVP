import 'package:flutter/material.dart';

/// Design tokens from Figma: WhiteBank / Screens V2.
class Brand {
  static const ink = Color(0xFF2D2D3D); // primary pill
  static const inkDark = Color(0xFF131214); // grey/100, row values
  static const base100 = Color(0xFF242424);
  static const base80 = Color(0xFF707070);
  static const label = Color(0xFF424242); // row labels
  static const topBar = Color(0xFF000000);
  static const backButton = Color(0xFF2A2A2A);
  static const lavender = Color(0xFFE4E2F3); // secondary pill, tiles
  static const page = Color(0xFFE6E4F2);
  static const divider = Color(0xFFE6E6E6);
  static const inputBorder = Color(0xFFD9D9D9);
  static const gold = Color(0xFFD88728);
  static const green = Color(0xFF2E7D5B);
  static const red = Color(0xFFB23138);
  static const blue = Color(0xFF435289);
  static const grey = Color(0xFF8A8A8A);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Brand.ink,
    primary: Brand.ink,
    secondary: Brand.lavender,
    error: Brand.red,
    surface: Colors.white,
  );
  final pillShape = WidgetStatePropertyAll<OutlinedBorder>(const StadiumBorder());
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: Brand.page,
    materialTapTargetSize: MaterialTapTargetSize.padded,
    appBarTheme: const AppBarTheme(
      backgroundColor: Brand.topBar,
      foregroundColor: Colors.white,
      centerTitle: true,
      elevation: 0,
      scrolledUnderElevation: 0,
      titleTextStyle:
          TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w600),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: ButtonStyle(
        shape: pillShape,
        minimumSize: const WidgetStatePropertyAll(Size(48, 48)),
        textStyle: const WidgetStatePropertyAll(
            TextStyle(fontSize: 16, fontWeight: FontWeight.w500)),
      ),
    ),
    dividerTheme: const DividerThemeData(color: Brand.divider, thickness: 1, space: 1),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      floatingLabelBehavior: FloatingLabelBehavior.always,
      labelStyle: const TextStyle(fontSize: 12, color: Brand.base80),
      floatingLabelStyle: const TextStyle(fontSize: 13, color: Brand.base80),
      hintStyle: const TextStyle(color: Brand.base80),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: Brand.inputBorder)),
      enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: Brand.inputBorder)),
      focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: Brand.ink, width: 1.5)),
    ),
  );
}

/// Colour for a stage chip: green good, red refused, grey withdrawn,
/// gold needs action, blue in progress.
Color stageColor(String stage) {
  switch (stage) {
    case 'APPROVED':
    case 'OFFER_SIGNED':
    case 'DISBURSED':
      return Brand.green;
    case 'NOT_APPROVED':
      return Brand.red;
    case 'WITHDRAWN':
      return Brand.grey;
    case 'DOCUMENTS_NEEDED':
      return Brand.gold;
    default:
      return Brand.blue;
  }
}

/// Number of steps on the loan progress tracker.
const progressStepCount = 7;

/// Index (0–6) of a stage on the 7-step tracker, or null for stages that
/// stop the request (NOT_APPROVED, WITHDRAWN) or are unknown.
int? stageProgressIndex(String stage) => switch (stage) {
      'RECEIVED' => 0,
      'CHECKING' => 1,
      'UNDER_REVIEW' || 'DOCUMENTS_NEEDED' => 2,
      'APPROVED' => 3,
      'OFFER_SIGNED' => 4,
      'PREPARING_LOAN' => 5,
      'DISBURSED' => 6,
      _ => null,
    };

class StageChip extends StatelessWidget {
  const StageChip({super.key, required this.stage, required this.label, this.onDark = false});
  final String stage;
  final String label;
  final bool onDark;

  @override
  Widget build(BuildContext context) {
    final c = stageColor(stage);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: onDark ? c : c.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: onDark ? c : c.withValues(alpha: 0.4)),
      ),
      child: Text(label,
          style: TextStyle(
              color: onDark ? Colors.white : c,
              fontWeight: FontWeight.w600,
              fontSize: 12)),
    );
  }
}

/// Label followed by a red " *" for required fields.
Widget requiredLabel(String text) => Text.rich(TextSpan(children: [
      TextSpan(text: '$text '),
      const TextSpan(text: '*', style: TextStyle(color: Brand.red)),
    ]));
