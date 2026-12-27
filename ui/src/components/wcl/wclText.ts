import { locale, localizeChinese } from '../../i18n/i18n';

export const copy = (english: string, chinese: string) =>
  locale === 'en-US' ? english : localizeChinese(chinese);

export function errorText(reason: unknown): string {
  switch (reason) {
    case 'auth': return copy('WCL authentication failed. Check your Client ID and Client Secret.', 'WCL 认证失败，请核对 Client ID 和 Client Secret。');
    case 'credentials': return copy('Connect the Warcraft Logs API in Settings to read this report.', '请先在设置中填写 Client ID 和 Client Secret，连接 Warcraft Logs API。');
    case 'code': return copy('Enter a Warcraft Logs report link or a 16-character report code.', '请输入 Warcraft Logs 战报链接或 16 位报告代码。');
    case 'report': return copy('The report is missing or unavailable through the public WCL API.', '战报不存在，或当前 WCL 公开 API 无法访问。');
    case 'limit': return copy('WCL rate limit reached. Try again after it resets.', '已达到 WCL API 限额，请在额度重置后重试。');
    case 'revision': return copy('The report changed. Refresh it before reading more events.', '战报已更新，请刷新战报后继续读取。');
    case 'cursor': return copy('WCL did not advance to a valid next page.', 'WCL 返回的下一页位置无效。');
    case 'fight': return copy('This fight is not in the report.', '这份战报中没有这场战斗。');
    case 'api': return copy('WCL rejected the query. Check report access or retry.', 'WCL 拒绝查询，请检查战报访问权限或稍后重试。');
    default: return copy('Could not read Warcraft Logs.', '无法读取 Warcraft Logs，请检查网络后重试。');
  }
}
