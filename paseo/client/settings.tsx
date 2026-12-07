import { useSettings } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { dataSettings } from "../shared/settings";

export function DataSettings() {
  const settings = useSettings(dataSettings);
  const [draft, setDraft] = useState<{ value: string; revision: string } | null>(null);
  if (settings.status === "loading") return <SettingsRow label="正在读取数据目录…" />;
  if (settings.status !== "ready") return <SettingsAction label={settings.error} actionLabel="恢复默认"
    onPress={() => { void settings.reset(); }} />;
  return <SettingsCard>
    <SettingsInput key={settings.revision} label="数据目录" hint="填写宿主上的 Docket 配置目录，留空使用默认目录。"
      placeholder="默认目录" initialValue={settings.values.dataHome}
      onChangeText={value => setDraft({ value, revision: settings.revision })} />
    <SettingsAction label="目录设置" actionLabel="保存" error={settings.saveError}
      disabled={draft?.revision !== settings.revision || settings.saving} onPress={async () => {
        if (draft && await settings.save({ ...settings.values, dataHome: draft.value.trim() }, draft.revision)) setDraft(null);
      }} />
    {!!settings.values.dataHome && <SettingsAction label="使用默认目录" actionLabel="恢复默认"
      disabled={settings.saving} onPress={async () => { if (await settings.save({ ...settings.values, dataHome: "" }, settings.revision)) setDraft(null); }} />}
    <SettingsSwitch label="由 Paseo 负责归档" hint="每天归档一次。使用 Herdr 侧栏归档时请保持关闭。"
      value={settings.values.archiveEnabled} disabled={settings.saving}
      onValueChange={archiveEnabled => { void settings.save({ ...settings.values, archiveEnabled }, settings.revision); }} />
  </SettingsCard>;
}
