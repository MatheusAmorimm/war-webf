import type {
  AccountPort,
  OpsDashboardMetrics,
} from '@/application/ports/account-port';
import {
  getBrandMonogram,
  getBrandName,
  getLocalizedEmpire,
  tr,
} from '@/presentation/i18n/translations';
import { ARMY_PALETTE } from '@/presentation/map/palette';
import { clearChildren, el } from '@/presentation/ui/dom';

function formatDuration(sec: number): string {
  const rounded = Math.max(0, Math.round(sec));
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat(tr('pt-BR', 'en-US'), {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function formatShortDay(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function formatUpdatedTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat(tr('pt-BR', 'en-US'), {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

// Owner-only Management & Telemetry Dashboard — strictly gated by DB private.ops_operators allowlist.
export class OpsDashboardModal {
  private readonly backdrop: HTMLElement;
  private readonly monogramEl: HTMLElement;
  private readonly headerKickerEl: HTMLElement;
  private readonly headerTitleEl: HTMLElement;
  private readonly livePillEl: HTMLElement;
  private readonly updatedEl: HTMLElement;
  private readonly refreshBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly footerLeftEl: HTMLElement;
  private readonly footerRightEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly account: AccountPort;

  private refreshTimer: number | null = null;
  private loading = false;
  private metrics: OpsDashboardMetrics | null = null;
  private errorMessage: string | null = null;

  constructor(root: HTMLElement, account: AccountPort) {
    this.account = account;

    this.monogramEl = el('div', {
      className:
        'w-11 h-11 rounded-xl bg-gradient-to-br from-[#edd26f] via-[#c4a259] to-[#6f501c] flex items-center justify-center text-[#140e07] font-black text-xl shadow-[0_0_24px_rgba(196,162,89,0.5)] border border-[#f8e7a0]/70',
      text: getBrandMonogram(),
    });
    this.headerKickerEl = el('div', {
      className: 'text-[10px] font-black uppercase tracking-[0.26em] text-emerald-300',
    });
    this.headerTitleEl = el('h2', {
      className: 'text-xl sm:text-2xl font-black tracking-[0.12em] text-white drop-shadow',
    });
    this.livePillEl = el('span', {
      className:
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-950/90 border border-emerald-400/60 text-[10px] font-black uppercase tracking-wider text-emerald-300',
      text: tr('● AO VIVO', '● LIVE'),
    });
    this.updatedEl = el('span', {
      className: 'text-[11px] font-mono text-slate-300 hidden sm:inline',
    });
    this.refreshBtn = el('button', {
      type: 'button',
      className:
        'px-3.5 py-2 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-sky-400/50 text-sky-200 text-xs font-bold cursor-pointer transition backdrop-blur-md',
      text: tr('↻ Atualizar', '↻ Refresh'),
      on: { click: () => void this.loadMetrics() },
    });
    this.closeBtn = el('button', {
      type: 'button',
      className:
        'px-3.5 py-2 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-slate-500/55 hover:border-[#edd26f]/70 text-slate-100 text-xs font-bold cursor-pointer transition backdrop-blur-md',
      text: tr('← Fechar', '← Close'),
      on: { click: () => this.close() },
    });

    this.bodyEl = el('div', { className: 'space-y-5' });

    const topBar = el(
      'header',
      {
        className:
          'war-page-header relative z-30 w-full px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-b from-[#040a12]/90 via-[#040a12]/55 to-transparent',
      },
      el(
        'div',
        { className: 'flex items-center gap-3.5' },
        this.monogramEl,
        el('div', undefined, this.headerKickerEl, this.headerTitleEl)
      ),
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-2' },
        this.livePillEl,
        this.updatedEl,
        this.refreshBtn,
        this.closeBtn
      )
    );

    this.footerLeftEl = el('span', undefined);
    this.footerRightEl = el('span', { className: 'text-[#edd26f] font-bold' });
    const footerBar = el(
      'div',
      {
        className:
          'w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300/80 border-t border-white/10 pt-3 mt-auto',
      },
      this.footerLeftEl,
      this.footerRightEl
    );

    const pageShell = el(
      'div',
      {
        className:
          'relative z-20 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 pb-8 pt-2 flex flex-col gap-5',
      },
      this.bodyEl,
      footerBar
    );

    const bgOverlay = el('div', {
      className:
        'pointer-events-none fixed inset-0 z-10 bg-gradient-to-r from-[#040a12]/92 via-[#05101c]/78 to-[#040a12]/88',
    });
    const bgBottomFade = el('div', {
      className:
        'pointer-events-none fixed inset-0 z-10 bg-gradient-to-t from-[#040a12]/96 via-transparent to-[#040a12]/60',
    });

    this.backdrop = el(
      'div',
      {
        className:
          'hidden fixed inset-0 z-50 overflow-y-auto flex flex-col bg-[#040a12] bg-cover bg-center bg-no-repeat',
        style: {
          backgroundImage: "url('/images/dossier-bg.jpg')",
        },
      },
      bgOverlay,
      bgBottomFade,
      topBar,
      pageShell
    );

    root.appendChild(this.backdrop);
  }

  refreshLocale(): void {
    this.renderChrome();
    if (this.isOpen()) {
      this.render();
    }
  }

  isOpen(): boolean {
    return !this.backdrop.classList.contains('hidden');
  }

  open(): void {
    this.backdrop.classList.remove('hidden');
    this.renderChrome();
    this.render();
    void this.loadMetrics();
    this.startAutoRefresh();
  }

  close(): void {
    this.stopAutoRefresh();
    this.backdrop.classList.add('hidden');
  }

  private startAutoRefresh(): void {
    this.stopAutoRefresh();
    this.refreshTimer = window.setInterval(() => {
      if (!this.isOpen() || document.visibilityState !== 'visible') return;
      void this.loadMetrics();
    }, 15_000);
  }

  private stopAutoRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private async loadMetrics(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.refreshBtn.disabled = true;
    const res = await this.account.fetchOpsMetrics();
    this.loading = false;
    this.refreshBtn.disabled = false;

    if (!res.ok || !res.data) {
      this.errorMessage =
        res.error ?? tr('Erro ao carregar métricas.', 'Failed to load metrics.');
    } else {
      this.metrics = res.data;
      this.errorMessage = null;
    }
    if (this.isOpen()) {
      this.render();
    }
  }

  private renderChrome(): void {
    this.monogramEl.textContent = getBrandMonogram();
    this.headerKickerEl.textContent = tr('Telemetria & Comunidade', 'Telemetry & Community');
    this.headerTitleEl.textContent = tr('PAINEL GERENCIAL', 'OPS DASHBOARD');
    this.livePillEl.textContent = tr('● AO VIVO (15s)', '● LIVE (15s)');
    this.refreshBtn.textContent = this.loading
      ? tr('↻ Carregando...', '↻ Loading...')
      : tr('↻ Atualizar', '↻ Refresh');
    this.closeBtn.textContent = tr('← Fechar', '← Close');
    this.footerLeftEl.textContent = tr(
      'Dados 100% agregados e anônimos (sem e-mails nem nomes de jogadores)',
      '100% aggregated anonymous telemetry (no emails or player names)'
    );
    this.footerRightEl.textContent = `${getBrandName()} — ${tr('Centro de Controle', 'Control Center')}`;
    this.updatedEl.textContent = this.metrics
      ? `${tr('Atualizado às', 'Updated')} ${formatUpdatedTime(this.metrics.generatedAt)}`
      : '';
  }

  private render(): void {
    this.renderChrome();
    clearChildren(this.bodyEl);

    if (this.errorMessage) {
      this.bodyEl.append(
        el(
          'div',
          {
            className:
              'rounded-2xl border border-red-500/60 bg-red-950/65 p-5 text-sm text-red-100 space-y-2 backdrop-blur-md',
          },
          el('div', {
            className: 'font-black uppercase tracking-wider text-red-300 text-xs',
            text: tr('Erro ao consultar telemetria', 'Telemetry Error'),
          }),
          el('p', { className: 'text-xs leading-relaxed', text: this.errorMessage })
        )
      );
      if (!this.metrics) return;
    }

    if (!this.metrics) {
      this.bodyEl.append(
        el('div', {
          className:
            'rounded-2xl border border-slate-700/80 bg-[#07131f]/86 p-10 text-center text-sm text-slate-300 backdrop-blur-md',
          text: tr('Carregando telemetria ao vivo...', 'Loading live telemetry...'),
        })
      );
      return;
    }

    const m = this.metrics;

    const kpiCard = (
      label: string,
      value: string,
      sublabel: string,
      borderClass: string,
      valueClass: string
    ) =>
      el(
        'div',
        {
          className: `rounded-2xl border ${borderClass} bg-[#07131f]/86 p-4 backdrop-blur-md shadow-xl space-y-1`,
        },
        el('div', {
          className: 'text-[10px] font-black uppercase tracking-[0.18em] text-slate-300',
          text: label,
        }),
        el('div', {
          className: `text-3xl sm:text-4xl font-black font-mono ${valueClass}`,
          text: value,
        }),
        el('div', {
          className: 'text-[11px] text-slate-400',
          text: sublabel,
        })
      );

    const sectionTitle = (icon: string, text: string, accent: string) =>
      el(
        'h3',
        {
          className: `text-xs font-black uppercase tracking-[0.22em] ${accent} flex items-center gap-2`,
        },
        el('span', { text: icon }),
        el('span', { text })
      );

    // 1. Live Now
    this.bodyEl.append(
      sectionTitle('🟢', tr('Tempo Real (últimos 90s)', 'Real Time (last 90s)'), 'text-emerald-300'),
      el(
        'div',
        { className: 'grid grid-cols-2 lg:grid-cols-4 gap-3' },
        kpiCard(
          tr('Jogadores Online', 'Players Online'),
          String(m.live.playersOnline),
          `${m.live.authenticatedOnline} ${tr('logados', 'signed in')} • ${m.live.guestsOnline} ${tr('convidados', 'guests')}`,
          'border-emerald-400/55',
          'text-emerald-300'
        ),
        kpiCard(
          tr('Partidas Rolando', 'Active Matches'),
          String(m.live.activeMatchesTotal),
          `${m.live.activeMatchesOnline} online • ${m.live.activeMatchesLocal} local`,
          'border-amber-400/55',
          'text-amber-300'
        ),
        kpiCard(
          tr('Em Batalha Agora', 'In Match Now'),
          String(m.live.playingPlayers),
          tr('Jogadores com partida aberta', 'Players currently playing'),
          'border-rose-400/50',
          'text-rose-300'
        ),
        kpiCard(
          tr('Salas em Espera', 'Waiting Lobbies'),
          String(m.live.waitingLobbies),
          `${m.live.lobbyPlayers} ${tr('jogador(es) no lobby', 'player(s) in lobby')}`,
          'border-sky-400/50',
          'text-sky-300'
        )
      )
    );

    // 2. Community & Growth
    this.bodyEl.append(
      sectionTitle('👥', tr('Comunidade & Crescimento', 'Community & Growth'), 'text-sky-300'),
      el(
        'div',
        { className: 'grid grid-cols-2 lg:grid-cols-4 gap-3' },
        kpiCard(
          tr('Cadastrados', 'Registered'),
          String(m.users.totalRegistered),
          `${m.users.confirmedEmails} ${tr('e-mails confirmados', 'confirmed emails')}`,
          'border-sky-400/50',
          'text-white'
        ),
        kpiCard(
          tr('Novos (7 dias)', 'New (7 days)'),
          String(m.users.new7d),
          `${m.users.new24h} ${tr('hoje (24h)', '24h')} • ${m.users.new30d} (30d)`,
          'border-cyan-400/45',
          'text-cyan-300'
        ),
        kpiCard(
          tr('Ativos (7 dias)', 'Active (7 days)'),
          String(m.users.active7d),
          tr('Jogadores que concluíram partida', 'Players completing matches'),
          'border-[#edd26f]/50',
          'text-[#edd26f]'
        ),
        kpiCard(
          tr('Social & Conquistas', 'Social & Medals'),
          String(m.social.acceptedFriendships),
          `${m.social.pendingFriendships} ${tr('pend.', 'pend.')} • ${m.social.totalAchievementsUnlocked} ${tr('medalhas', 'medals')}`,
          'border-purple-400/45',
          'text-purple-300'
        )
      )
    );

    // 3. Match Performance
    this.bodyEl.append(
      sectionTitle('⚔️', tr('Desempenho das Partidas', 'Match Performance'), 'text-[#edd26f]'),
      el(
        'div',
        { className: 'grid grid-cols-2 lg:grid-cols-4 gap-3' },
        kpiCard(
          tr('Partidas Finalizadas', 'Finished Matches'),
          String(m.matches.totalFinished),
          `${m.matches.finished24h} (24h) • ${m.matches.finished7d} (7d)`,
          'border-[#edd26f]/50',
          'text-[#edd26f]'
        ),
        kpiCard(
          tr('Modo de Jogo', 'Game Mode'),
          `${m.matches.onlineCount}/${m.matches.localCount}`,
          tr('Online / Local', 'Online / Local'),
          'border-sky-400/40',
          'text-sky-200'
        ),
        kpiCard(
          tr('Média por Partida', 'Match Averages'),
          `${m.matches.avgRounds}`,
          `${tr('rodadas', 'rounds')} • ${formatDuration(m.matches.avgDurationSec)}`,
          'border-emerald-400/40',
          'text-emerald-200'
        ),
        kpiCard(
          tr('Combate Total', 'Total Combat'),
          String(m.matches.totalBattles),
          `🚩${m.matches.totalConquests} • 💀${m.matches.totalEliminations}`,
          'border-rose-400/40',
          'text-rose-200'
        )
      )
    );

    // 4. 14-day Activity Chart + Empire Popularity
    const maxDayVal = Math.max(
      1,
      ...m.dailyActivity.flatMap((d) => [d.matches, d.signups])
    );

    const chartBars = el(
      'div',
      { className: 'grid grid-cols-14 gap-1.5 items-end h-36 pt-2' },
      ...m.dailyActivity.map((d) => {
        const matchPct = Math.round((d.matches / maxDayVal) * 100);
        const signupPct = Math.round((d.signups / maxDayVal) * 100);
        const tip = `${formatShortDay(d.day)} — ${d.matches} ${tr('partidas', 'matches')}, ${d.signups} ${tr('cadastros', 'signups')}`;
        return el(
          'div',
          { className: 'flex flex-col items-center gap-1 h-full justify-end min-w-0', title: tip },
          el(
            'div',
            { className: 'w-full flex-1 flex items-end justify-center gap-0.5' },
            el('div', {
              className: 'w-1/2 rounded-t bg-gradient-to-t from-[#c4a259] to-[#edd26f] transition-all',
              style: { height: d.matches > 0 ? `${Math.max(8, matchPct)}%` : '2px', opacity: d.matches > 0 ? '1' : '0.2' },
            }),
            el('div', {
              className: 'w-1/2 rounded-t bg-gradient-to-t from-sky-600 to-cyan-300 transition-all',
              style: { height: d.signups > 0 ? `${Math.max(8, signupPct)}%` : '2px', opacity: d.signups > 0 ? '1' : '0.2' },
            })
          ),
          el('span', {
            className: 'text-[8px] sm:text-[9px] font-mono text-slate-400 truncate w-full text-center',
            text: formatShortDay(d.day).slice(0, 2),
          })
        );
      })
    );

    const chartCard = el(
      'div',
      {
        className:
          'lg:col-span-2 rounded-2xl border border-slate-700/75 bg-[#07131f]/86 p-4 sm:p-5 backdrop-blur-md space-y-3',
      },
      el(
        'div',
        { className: 'flex flex-wrap items-center justify-between gap-2' },
        el('div', {
          className: 'text-xs font-black uppercase tracking-[0.18em] text-white',
          text: tr('Atividade (Últimos 14 Dias)', 'Activity (Last 14 Days)'),
        }),
        el(
          'div',
          { className: 'flex items-center gap-3 text-[10px] font-bold' },
          el(
            'span',
            { className: 'flex items-center gap-1 text-[#edd26f]' },
            el('span', { className: 'w-2 h-2 rounded-sm bg-[#edd26f]' }),
            tr('Partidas', 'Matches')
          ),
          el(
            'span',
            { className: 'flex items-center gap-1 text-sky-300' },
            el('span', { className: 'w-2 h-2 rounded-sm bg-sky-400' }),
            tr('Cadastros', 'Signups')
          )
        )
      ),
      chartBars
    );

    const maxEmpire = Math.max(1, ...m.empireDistribution.map((e) => e.count));
    const empireCard = el(
      'div',
      {
        className:
          'rounded-2xl border border-slate-700/75 bg-[#07131f]/86 p-4 sm:p-5 backdrop-blur-md space-y-3',
      },
      el('div', {
        className: 'text-xs font-black uppercase tracking-[0.18em] text-white',
        text: tr('Impérios Mais Jogados', 'Top Played Empires'),
      }),
      m.empireDistribution.length === 0
        ? el('div', {
            className: 'text-xs text-slate-400 py-6 text-center',
            text: tr('Sem dados ainda.', 'No data yet.'),
          })
        : el(
            'div',
            { className: 'space-y-2' },
            ...m.empireDistribution.map((entry) => {
              const pal = ARMY_PALETTE[entry.color];
              const emp = getLocalizedEmpire(entry.color, pal);
              const pct = Math.max(6, Math.round((entry.count / maxEmpire) * 100));
              return el(
                'div',
                { className: 'space-y-0.5' },
                el(
                  'div',
                  { className: 'flex items-center justify-between text-[11px]' },
                  el('span', {
                    className: 'font-bold truncate',
                    style: { color: pal.emblem },
                    text: emp.empire,
                  }),
                  el('span', {
                    className: 'font-mono text-slate-300',
                    text: String(entry.count),
                  })
                ),
                el(
                  'div',
                  { className: 'h-1.5 w-full rounded-full bg-slate-900 overflow-hidden' },
                  el('div', {
                    className: 'h-full rounded-full transition-all',
                    style: { width: `${pct}%`, backgroundColor: pal.fill },
                  })
                )
              );
            })
          )
    );

    this.bodyEl.append(
      el('div', { className: 'grid grid-cols-1 lg:grid-cols-3 gap-4' }, chartCard, empireCard)
    );

    // 5. Recent Anonymous Matches
    const recentList =
      m.recentMatches.length === 0
        ? el('div', {
            className: 'text-xs text-slate-400 py-5 text-center',
            text: tr('Nenhuma partida finalizada ainda.', 'No finished matches yet.'),
          })
        : el(
            'div',
            { className: 'space-y-2' },
            ...m.recentMatches.map((rm) => {
              const pal = ARMY_PALETTE[rm.winnerColor];
              const emp = getLocalizedEmpire(rm.winnerColor, pal);
              return el(
                'div',
                {
                  className:
                    'rounded-xl border border-slate-700/70 bg-[#06101a]/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs',
                },
                el(
                  'div',
                  { className: 'flex flex-wrap items-center gap-2 min-w-0' },
                  el('span', {
                    className:
                      'px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-bold uppercase text-slate-200',
                    text: rm.mode === 'online' ? 'Online' : 'Local',
                  }),
                  el('span', {
                    className: 'font-extrabold',
                    style: { color: pal.emblem },
                    text: `${tr('Vitória', 'Win')}: ${emp.empire}`,
                  }),
                  el('span', {
                    className: 'text-slate-400 text-[11px]',
                    text:
                      rm.victoryMode === 'domination'
                        ? tr('• Dominação', '• Domination')
                        : tr('• Objetivo', '• Objective'),
                  })
                ),
                el(
                  'div',
                  { className: 'flex items-center gap-3 font-mono text-[11px] text-slate-300' },
                  el('span', { text: `👥${rm.playerCount}${rm.botCount > 0 ? ` (${rm.botCount} bot)` : ''}` }),
                  el('span', { text: `${rm.rounds} ${tr('rod.', 'rd.')}` }),
                  el('span', { text: formatDuration(rm.durationSec) }),
                  el('span', { className: 'text-slate-400', text: formatDateTime(rm.endedAt) })
                )
              );
            })
          );

    this.bodyEl.append(
      el(
        'div',
        {
          className:
            'rounded-2xl border border-slate-700/75 bg-[#07131f]/86 p-4 sm:p-5 backdrop-blur-md space-y-3',
        },
        el(
          'div',
          { className: 'flex flex-wrap items-center justify-between gap-2' },
          el('div', {
            className: 'text-xs font-black uppercase tracking-[0.18em] text-white',
            text: tr('Últimas 10 Partidas (Anônimas)', 'Last 10 Matches (Anonymous)'),
          }),
          el('span', {
            className: 'text-[10px] text-slate-400',
            text: `${tr('Objetivo', 'Objective')}: ${m.matches.objectiveWins} • ${tr('Dominação', 'Domination')}: ${m.matches.dominationWins}`,
          })
        ),
        recentList
      )
    );

    // 6. Security & Honeypot Alerts (optional when migration 006 is applied)
    if (m.security) {
      const sec = m.security;
      const eventRows =
        sec.recentEvents.length === 0
          ? el('div', {
              className: 'text-xs text-emerald-300/85 py-4 text-center',
              text: tr(
                'Nenhum disparo de honeypot ou bloqueio registrado.',
                'No honeypot hits or rate-limit alerts recorded.'
              ),
            })
          : el(
              'div',
              { className: 'space-y-1.5' },
              ...sec.recentEvents.map((ev) =>
                el(
                  'div',
                  {
                    className:
                      'rounded-lg border border-rose-500/35 bg-rose-950/20 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]',
                  },
                  el(
                    'div',
                    { className: 'flex flex-wrap items-center gap-2 min-w-0' },
                    el('span', {
                      className:
                        'px-1.5 py-0.5 rounded bg-rose-900/60 border border-rose-400/50 text-rose-200 font-mono text-[10px] font-bold',
                      text: ev.eventType,
                    }),
                    el('span', {
                      className: 'text-slate-300 truncate max-w-[340px]',
                      text: ev.detail || '—',
                    })
                  ),
                  el('span', {
                    className: 'font-mono text-[10px] text-slate-400 shrink-0',
                    text: formatDateTime(ev.createdAt),
                  })
                )
              )
            );

      this.bodyEl.append(
        sectionTitle('🛡️', tr('Segurança & Honeypots', 'Security & Honeypots'), 'text-rose-300'),
        el(
          'div',
          { className: 'grid grid-cols-3 gap-3' },
          kpiCard(
            tr('Alertas (24h)', 'Alerts (24h)'),
            String(sec.hits24h),
            tr('Honeypots + limites', 'Honeypots + rate limits'),
            'border-rose-500/45',
            sec.hits24h > 0 ? 'text-rose-300' : 'text-emerald-300'
          ),
          kpiCard(
            tr('Alertas (7d)', 'Alerts (7d)'),
            String(sec.hits7d),
            tr('Última semana', 'Past 7 days'),
            'border-amber-500/40',
            'text-amber-300'
          ),
          kpiCard(
            tr('Eventos Totais', 'Total Events'),
            String(sec.totalEvents),
            tr('Retenção: últimos 500', 'Rolling cap: 500'),
            'border-slate-600/70',
            'text-slate-100'
          )
        ),
        el(
          'div',
          {
            className:
              'rounded-2xl border border-rose-500/35 bg-[#07131f]/86 p-4 backdrop-blur-md space-y-2.5',
          },
          el('div', {
            className: 'text-xs font-black uppercase tracking-[0.18em] text-rose-200',
            text: tr('Últimos Eventos de Segurança', 'Recent Security Events'),
          }),
          eventRows
        )
      );
    }
  }
}

