import type { Game } from '../../api/types';
import { IN_DESKTOP_APP } from '../../build';
import { locale } from '../../i18n/i18n';
import { createTooltipHook } from '../tooltipRequest';

export interface OnlineSpell {
  name?: string;
  description?: string;
  auraDescription?: string;
  facts: string[];
}

const chinese = /\p{Script=Han}/u;
const blocks = new Set(['BR', 'DIV', 'LI', 'P', 'TABLE', 'TD', 'TH', 'TR']);
const ignored = new Set(['IFRAME', 'MATH', 'NOSCRIPT', 'OBJECT', 'SCRIPT', 'STYLE', 'SVG', 'TEMPLATE']);

function parseFragment(html: string) {
  // Template contents are inert and never inserted into the running document.
  // Only the resulting strings leave this module.
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}

function localizeText(text: string) {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]|\p{Cf}/gu, '')
    .replace(/\|(?:c[\da-f]{8}|r)/gi, '')
    .replace(/\[([^\[\]]*\b(?:Spell Power|Attack Power|Weapon Damage)[^\[\]]*)\]/gi, '$1')
    .replace(/\bof\s+(?=(?:Spell Power|Attack Power|Weapon Damage)\b)/gi, '')
    .replace(/\bSpell Power\b/gi, '法术强度')
    .replace(/\bAttack Power\b/gi, '攻击强度')
    .replace(/\bWeapon Damage\b/gi, '武器伤害')
    .replace(/(\d(?:\.\d+)?)\s*\*\s*(?=\d)/g, '$1 × ')
    .replace(/\(\s*((?:\d+(?:\.\d+)?)\s*×\s*(?:\d+(?:\.\d+)?))\s*\)/g, '（$1）')
    .replace(/\(\s*([\d.]+)%\s*(法术强度|攻击强度|武器伤害)\s*\)/g, '（$1%$2）')
    .replace(/(法力值)\s+值/g, '$1')
    .replace(/[^\S\r\n]+/g, ' ')
    .trim();
}

function textLines(root: Node, skip?: Element) {
  const parts: string[] = [];
  const visit = (node: Node) => {
    if (node === skip || (node instanceof Element
      && (node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || ignored.has(node.tagName)))) return;
    if (node.nodeType === Node.TEXT_NODE) {
      // Newlines between elements in the response are formatting whitespace.
      parts.push((node.nodeValue ?? '').replace(/[\r\n]+/g, ' '));
      return;
    }
    const split = node instanceof Element && blocks.has(node.tagName);
    if (split) parts.push('\n');
    node.childNodes.forEach(visit);
    if (split) parts.push('\n');
  };
  visit(root);
  return parts.join('').split('\n').map(localizeText).filter(line => chinese.test(line));
}

function matchesSpell(link: Element, expectedId: number) {
  try {
    const url = new URL(link.getAttribute('href') ?? '', 'https://www.wowhead.com');
    const match = /^\/(?:forever\/)?(?:cn\/)?spell=(\d+)(?:\/|$)/.exec(url.pathname);
    return url.origin === 'https://www.wowhead.com' && match !== null && Number(match[1]) === expectedId;
  } catch {
    return false;
  }
}

export function parseSpellTooltip(data: unknown, expectedId: number): OnlineSpell | null {
  if (!Number.isSafeInteger(expectedId) || expectedId <= 0 || data === null || typeof data !== 'object') return null;
  const { tooltip, buff } = data as { tooltip?: unknown; buff?: unknown };
  if (typeof tooltip !== 'string' || tooltip.length > 100000) return null;
  const tables = [...parseFragment(tooltip).children].filter(element => element.tagName === 'TABLE');
  const heading = tables[0];
  const link = heading?.querySelector('a.whtt-name[href]');
  if (!heading || !link || !matchesSpell(link, expectedId)) return null;

  const name = textLines(link).join(' ') || undefined;
  const description = tables.slice(1).flatMap(table => textLines(table)).join('\n') || undefined;
  const aura = typeof buff === 'string' && buff.length <= 100000
    ? [...parseFragment(buff).children].filter(element => element.tagName === 'TABLE')
    : [];
  const auraDescription = aura.slice(1).flatMap(table => textLines(table)).join('\n') || undefined;
  if (!description && !auraDescription) return null;
  return { name, description, auraDescription, facts: [...new Set(textLines(heading, link))] };
}

const useRemoteSpellTooltip = createTooltipHook(parseSpellTooltip);

export function useWowheadSpell(game: Game['kind'], spellId: number, enabled: boolean) {
  const dataEnv = game === 'retail' ? '1' : game === 'forever' ? '16' : null;
  const url = enabled && IN_DESKTOP_APP && locale === 'zh-CN' && dataEnv && Number.isSafeInteger(spellId) && spellId > 0
    ? `https://nether.wowhead.com/tooltip/spell/${spellId}?dataEnv=${dataEnv}&locale=4`
    : null;
  return useRemoteSpellTooltip(url, spellId);
}
