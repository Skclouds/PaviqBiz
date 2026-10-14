import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { downloadPdf, openPdf, sharePdf } from "@/lib/documents";
import { colors, font, space } from "@/theme";

/** Open or share a PDF the server builds from the saved record. */
export function PdfActions({
  path,
  filename,
  openLabel,
  shareLabel,
}: {
  path: string;
  filename: string;
  openLabel: string;
  shareLabel: string;
}) {
  const { t } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: "open" | "share") => {
    setBusy(true);
    setError(null);
    try {
      const file = await downloadPdf(path, filename);
      if (action === "open") await openPdf(file);
      else await sharePdf(file, shareLabel);
    } catch {
      setError(t("sale.pdfError"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.pdf}>
      <View style={styles.pdfButtons}>
        <View style={styles.flex}>
          <Button title={busy ? t("sale.preparing") : openLabel} variant="outline" disabled={busy} onPress={() => void run("open")} />
        </View>
        <View style={styles.flex}>
          <Button title={shareLabel} variant="outline" disabled={busy} onPress={() => void run("share")} />
        </View>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pdf: { gap: space.xs },
  pdfButtons: { flexDirection: "row", gap: space.md },
  flex: { flex: 1 },
  error: { color: colors.danger, fontSize: font.sm },
});
