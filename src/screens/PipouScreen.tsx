import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Linking,
  Platform,
} from "react-native";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import * as DocumentPicker from "expo-document-picker";
import { registerForPushNotifications } from "../services/notifications";
const API = "https://pipou-retaguarda.vercel.app/pessoas/api";
export default function PipouScreen({ route }: any) {
  const [client, setClient] = useState<SupabaseClient | null>(null),
    [tablet, setTablet] = useState(false),
    [deviceToken, setDeviceToken] = useState(""),
    [login, setLogin] = useState(""),
    [password, setPassword] = useState(""),
    [employee, setEmployee] = useState<any>(null),
    [data, setData] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [tab, setTab] = useState(route?.params?.tab ?? "Ponto");
  useEffect(() => {
    if (route?.params?.tab) setTab(route.params.tab);
  }, [route?.params]);
  useEffect(() => {
    let mounted = true;
    fetch(API + "/funcionario/config")
      .then((r) => r.json())
      .then((c) => {
        if (c.url !== "https://nasvczssqtuasudpvkum.supabase.co" || !c.key)
          throw Error("Configuração indisponível.");
        if (mounted)
          setClient(
            createClient(c.url, c.key, {
              auth: { persistSession: false, autoRefreshToken: false },
            }),
          );
      })
      .catch((e) => setMessage(e.message));
    if (Platform.OS !== "web")
      SecureStore.getItemAsync("pipou-tablet")
        .then((t) => {
          if (t && mounted) {
            setDeviceToken(t);
            setTablet(true);
          }
        })
        .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);
  useEffect(
    () => () => {
      void client?.auth.signOut({ scope: "local" });
    },
    [client],
  );
  async function api(path: string, body?: any) {
    const session = await client?.auth.getSession();
    const r = await fetch(API + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(session?.data.session
          ? { Authorization: "Bearer " + session.data.session.access_token }
          : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const b = await r.json();
    if (!r.ok) throw Error(b.error ?? b.message ?? "Falha na operação.");
    return b;
  }
  async function refresh() {
    const b = await api("/funcionario");
    setData(b);
    setEmployee(b.employee);
  }
  async function enter() {
    if (!client) return;
    setBusy(true);
    setMessage("");
    try {
      if (tablet) {
        const b = await api("/tablet/login", {
          cpf: login.replace(/\D/g, ""),
          password,
          tabletToken: deviceToken,
        });
        const r = await client.auth.setSession(b.session);
        if (r.error) throw r.error;
        setEmployee(b.employee);
        if (Platform.OS !== "web")
          await SecureStore.setItemAsync("pipou-tablet", deviceToken);
      } else {
        const r = await client.auth.signInWithPassword({
          email: login.trim(),
          password,
        });
        if (r.error) throw r.error;
        await refresh();
        const loginToken = r.data.session?.access_token;
        registerForPushNotifications()
          .then(async (t) => {
            const current = await client.auth.getSession();
            // A permission prompt can finish after logout or an employee switch.
            if (!t || !loginToken || current.data.session?.access_token !== loginToken) return;
            const response = await fetch(API + "/funcionario", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: "Bearer " + loginToken,
              },
              body: JSON.stringify({ action: "push", token: t }),
            });
            if (!response.ok) throw Error("Não foi possível registrar notificações.");
          })
          .catch(() => {});
      }
      setPassword("");
      setTab(tablet ? "Ponto" : (route?.params?.tab ?? "Ponto"));
    } catch (e: any) {
      setMessage(e.message ?? "Não foi possível entrar.");
      setEmployee(null);
      setData(null);
      setPassword("");
      await client.auth.signOut({ scope: "local" });
    } finally {
      setBusy(false);
    }
  }
  async function leave() {
    // Clear the employee UI before the network request, including on failure.
    setEmployee(null);
    setData(null);
    setPassword("");
    setLogin("");
    await client?.auth.signOut({ scope: "local" });
  }
  async function punch(tipo: string) {
    if (!client || !employee) return;
    setBusy(true);
    try {
      const r = await client.rpc("insert_web_punch_v2", {
        p_employee_id: employee.id,
        p_tipo: tipo,
        p_device_info: JSON.stringify({
          source: tablet ? "company_tablet" : "pipou_mobile",
          ...(tablet ? { tabletToken: deviceToken } : {}),
        }),
      });
      if (r.error) throw r.error;
      setMessage("Ponto registrado para " + employee.nome + ".");
    } catch (e: any) {
      setMessage(e.message ?? "Ponto não registrado.");
    } finally {
      try {
        if (tablet) await leave();
      } finally {
        setBusy(false);
      }
    }
  }
  async function upload(tipo: string) {
    if (!client || !employee) return;
    setBusy(true);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "application/pdf",
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled) return;
      const f = picked.assets[0];
      if (!f) return;
      const prepared = await api("/funcionario", {
        action: "document_prepare",
        employeeId: employee.id,
        tipo,
      });
      const bytes = await (await fetch(f.uri)).arrayBuffer();
      if (bytes.byteLength > 10 * 1024 * 1024) throw Error("Envie até 10 MB.");
      const sent = await client.storage
        .from("employee-documents")
        .uploadToSignedUrl(prepared.path, prepared.token, bytes, {
          contentType: "application/pdf",
        });
      if (sent.error) throw sent.error;
      await api("/funcionario", {
        action: "document_complete",
        employeeId: employee.id,
        tipo,
        path: prepared.path,
        name: f.name,
      });
      setMessage("Documento enviado para conferência do RH.");
      await refresh();
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  const button = (label: string, fn: () => void, key = label) => (
    <TouchableOpacity key={key} disabled={busy} style={s.button} onPress={fn}>
      <Text style={s.buttonText}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <ScrollView
      contentContainerStyle={s.container}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={s.title}>
        Pipou · {tablet ? "Tablet da empresa" : "Área do funcionário"}
      </Text>
      {!employee ? (
        <>
          <Text>Use a conta individual ativada pelo RH do Pipou.</Text>
          {button(tablet ? "Usar como celular" : "Usar como tablet", () => {
            setTablet(!tablet);
            setLogin("");
            setPassword("");
          })}
          {tablet && (
            <TextInput
              style={s.input}
              placeholder="Código de ativação do tablet"
              value={deviceToken}
              onChangeText={setDeviceToken}
              secureTextEntry
              autoComplete="off"
            />
          )}
          <TextInput
            style={s.input}
            placeholder={tablet ? "CPF" : "E-mail da conta Pipou"}
            value={login}
            onChangeText={setLogin}
            keyboardType={tablet ? "number-pad" : "email-address"}
            autoCapitalize="none"
            autoComplete="off"
          />
          <TextInput
            style={s.input}
            placeholder="Senha individual"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="off"
          />
          {button("Entrar", () => void enter())}
          {button(
            "Solicitar acesso ao RH",
            () =>
              void Linking.openURL(
                "https://pipou-retaguarda.vercel.app/cadastro",
              ),
          )}
        </>
      ) : (
        <>
          <Text style={s.heading}>
            {employee.nome} {employee.sobrenome}
          </Text>
          {!tablet && (
            <View style={s.nav}>
              {[
                "Ponto",
                "Mensagens",
                "Feedback",
                "Documentos",
                "Holerites",
              ].map((t) => button(t, () => setTab(t)))}
            </View>
          )}
          {(tablet || tab === "Ponto") && (
            <>
              <Text>
                {tablet
                  ? "A sessão será encerrada após cada tentativa de registro."
                  : "Registre entrada, intervalo e saída. A empresa pode exigir o tablet cadastrado."}
              </Text>
              {[
                ["entrada", "Entrada"],
                ["intervalo_inicio", "Início do intervalo"],
                ["intervalo_fim", "Fim do intervalo"],
                ["saida", "Saída"],
              ].map(([tipo, label]) =>
                button(label!, () => void punch(tipo!), tipo),
              )}
            </>
          )}
          {!tablet && tab === "Mensagens" && (
            <>
              {(data?.employee_inbox_messages ?? []).map((m: any) => (
                <View key={m.id} style={s.card}>
                  <Text style={s.heading}>{m.title}</Text>
                  <Text>{m.body}</Text>
                  {button(
                    "Marcar como lido",
                    () =>
                      void api("/funcionario", {
                        action: "read",
                        messageId: m.id,
                      })
                        .then(() => setMessage("Leitura confirmada."))
                        .catch((e) => setMessage(e.message)),
                    m.id,
                  )}
                </View>
              ))}
            </>
          )}
          {!tablet && tab === "Feedback" && (
            <>
              {(data?.employee_monthly_feedback ?? []).map((f: any) => (
                <View style={s.card} key={f.id}>
                  <Text>{f.period}</Text>
                  <View style={s.gauge}>
                    <View
                      style={[
                        s.arc,
                        {
                          borderTopColor: "#d5ac28",
                          borderLeftColor: "#c94848",
                          borderRightColor: "#28996b",
                        },
                      ]}
                    />
                    <View
                      style={[
                        s.needle,
                        {
                          transform: [
                            { rotate: `${-90 + (f.rating - 1) * 45}deg` },
                          ],
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      s.heading,
                      {
                        color:
                          f.rating <= 2
                            ? "#c94848"
                            : f.rating === 3
                              ? "#a17c13"
                              : "#22835f",
                      },
                    ]}
                  >
                    {f.rating}/5 ·{" "}
                    {f.rating <= 2
                      ? "Vermelho"
                      : f.rating === 3
                        ? "Amarelo"
                        : "Verde"}
                  </Text>
                  <Text>{f.message}</Text>
                </View>
              ))}
              {!data?.employee_monthly_feedback?.length && (
                <Text>Não avaliado.</Text>
              )}
            </>
          )}
          {!tablet && tab === "Documentos" && (
            <>
              {(data?.requirements ?? []).map((r: any) => {
                const docs = (data?.employee_documents ?? []).filter(
                  (d: any) => d.tipo === r.tipo,
                );
                return (
                  <View key={r.id} style={s.card}>
                    <Text style={s.heading}>
                      {r.name} · {r.required ? "Obrigatório" : "Opcional"}
                    </Text>
                    <Text>Prazo: {r.deadline_days} dias após admissão.</Text>
                    <Text>
                      {docs.length
                        ? docs.map((d: any) => d.review_status).join(", ")
                        : "Pendente de envio"}
                    </Text>
                    {button("Enviar PDF", () => void upload(r.tipo), r.id)}
                  </View>
                );
              })}
            </>
          )}
          {!tablet && tab === "Holerites" && (
            <>
              {(data?.documents ?? [])
                .filter((d: any) => {
                  try {
                    return (
                      JSON.parse(d.notes ?? "null")?.kind === "payslip_uploaded"
                    );
                  } catch {
                    return false;
                  }
                })
                .map((d: any) => (
                  <View key={d.id} style={s.card}>
                    <Text>{d.name}</Text>
                    {button(
                      "Abrir recibo",
                      () =>
                        void api("/funcionario", {
                          action: "pdf",
                          documentId: d.id,
                        })
                          .then((r) => Linking.openURL(r.url))
                          .catch((e) => setMessage(e.message)),
                      d.id,
                    )}
                  </View>
                ))}
            </>
          )}
          {button("Sair da conta", () => void leave())}
        </>
      )}
      {busy && <ActivityIndicator />}
      <Text accessibilityLiveRegion="polite" style={s.notice}>
        {message}
      </Text>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  container: {
    padding: 24,
    paddingTop: 55,
    gap: 16,
    backgroundColor: "#f8f7f3",
    flexGrow: 1,
  },
  title: { fontSize: 26, fontWeight: "700", color: "#75610d" },
  heading: { fontSize: 18, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderColor: "#c8c3b6",
    borderRadius: 8,
    padding: 14,
    backgroundColor: "#fff",
  },
  button: {
    backgroundColor: "#7d680d",
    padding: 15,
    borderRadius: 8,
    alignItems: "center",
    marginVertical: 4,
  },
  buttonText: { color: "#fff", fontWeight: "600" },
  card: {
    padding: 18,
    borderWidth: 1,
    borderColor: "#ddd8cd",
    borderRadius: 12,
    gap: 12,
    marginVertical: 8,
  },
  nav: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  notice: { fontSize: 14, color: "#5f4c10" },
  gauge: { width: 180, height: 92, overflow: "hidden", alignSelf: "center" },
  arc: {
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 18,
    borderBottomColor: "transparent",
  },
  needle: {
    position: "absolute",
    width: 3,
    height: 65,
    backgroundColor: "#222",
    bottom: -30,
    left: 89,
    transformOrigin: "bottom",
  },
});
