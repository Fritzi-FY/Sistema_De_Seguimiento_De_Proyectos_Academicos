import React, { useState, useEffect, useCallback } from 'react';
import type { AIAnalysisFocus, AIAnalysisRequest, AIAnalysisResponse } from '@is488/shared';
import {
  generateProjectAISummary,
  AIAssistantServiceError,
} from '../services/ai-assistant.service.js';
import {
  Sparkles,
  Loader2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ListOrdered,
  RefreshCw,
  Clock,
  Cpu,
} from 'lucide-react';
import { Button, Card, Dialog, FormField, Select } from './ui/index.js';

export interface ProjectAIAssistantModalProps {
  isOpen: boolean;
  projectId: string;
  projectTitle: string;
  onClose: () => void;
  summaryFetcher?: (projectId: string, request?: AIAnalysisRequest) => Promise<AIAnalysisResponse>;
}

export type ModalState = 'idle' | 'loading' | 'success' | 'error';

function formatGenerationDate(isoString: string): string {
  try {
    return new Date(isoString).toLocaleString('es-PE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return isoString;
  }
}

export const ProjectAIAssistantModal: React.FC<ProjectAIAssistantModalProps> = ({
  isOpen,
  projectId,
  projectTitle,
  onClose,
  summaryFetcher = generateProjectAISummary,
}) => {
  const [state, setState] = useState<ModalState>('idle');
  const [focus, setFocus] = useState<AIAnalysisFocus>('full');
  const [analysis, setAnalysis] = useState<AIAnalysisResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | null>(null);

  // Restablecer estado al abrir o cambiar de proyecto
  useEffect(() => {
    if (isOpen) {
      setState('idle');
      setAnalysis(null);
      setErrorMessage(null);
      setRetryAfterSeconds(null);
      setFocus('full');
    }
  }, [isOpen, projectId]);

  const handleGenerate = useCallback(
    async (selectedFocus: AIAnalysisFocus = focus) => {
      setState('loading');
      setErrorMessage(null);
      setRetryAfterSeconds(null);

      try {
        const result = await summaryFetcher(projectId, { focus: selectedFocus });
        setAnalysis(result);
        setState('success');
      } catch (err: unknown) {
        setState('error');
        if (err instanceof AIAssistantServiceError) {
          setErrorMessage(err.userMessage);
          setRetryAfterSeconds(err.retryAfterSeconds ?? null);
        } else if (err instanceof Error) {
          setErrorMessage(err.message);
        } else {
          setErrorMessage(
            'Ocurrió un error inesperado al consultar el asistente de IA. Por favor intente más tarde.',
          );
        }
      }
    },
    [projectId, focus, summaryFetcher],
  );

  const footerContent =
    state === 'success' ? (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => handleGenerate(focus)}
          data-testid="refresh-ai-analysis-btn"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Actualizar análisis
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={onClose}
          data-testid="success-close-ai-assistant-modal-btn"
        >
          Entendido
        </Button>
      </div>
    ) : undefined;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Asistente de Gestión y Seguimiento IA"
      description={projectTitle}
      titleId="ai-assistant-modal-title"
      maxWidthClass="max-w-2xl"
      closeLabel="Cerrar asistente"
      closeDisabled={state === 'loading'}
      closeButtonTestId="close-ai-assistant-modal-btn"
      headerIcon={<Sparkles className="h-5 w-5" aria-hidden="true" />}
      footer={footerContent}
    >
      <div className="space-y-6">
        {state === 'idle' && (
          <div className="space-y-5 py-4 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Sparkles className="h-7 w-7" aria-hidden="true" />
            </div>
            <div className="mx-auto max-w-md space-y-1.5">
              <h4 className="text-base font-semibold text-foreground">
                Generar Resumen de Avance y Riesgos
              </h4>
              <p className="text-xs leading-relaxed text-foreground-secondary">
                El asistente examina el tablero Kanban y tareas activas para identificar el
                progreso, cuellos de botella y próximos pasos sugeridos.
              </p>
            </div>

            <div className="mx-auto max-w-xs text-left">
              <FormField id="ai-focus-select" label="Enfoque del análisis:">
                <Select value={focus} onChange={(e) => setFocus(e.target.value as AIAnalysisFocus)}>
                  <option value="full">
                    Análisis Completo (Progreso + Riesgos + Próximos pasos)
                  </option>
                  <option value="risks">Énfasis en Riesgos y Bloqueos</option>
                  <option value="progress">Énfasis en Avance de Tareas</option>
                </Select>
              </FormField>
            </div>

            <div>
              <Button
                type="button"
                onClick={() => handleGenerate(focus)}
                data-testid="generate-ai-analysis-btn"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Iniciar Análisis con IA
              </Button>
            </div>
          </div>
        )}

        {state === 'loading' && (
          <div
            role="status"
            aria-live="polite"
            data-testid="ai-assistant-loading"
            className="flex flex-col items-center justify-center space-y-3 py-12 text-center"
          >
            <Loader2 className="h-9 w-9 animate-spin text-primary" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-foreground">
                Analizando el estado del proyecto...
              </p>
              <p className="text-xs text-foreground-secondary">
                Procesando tablero Kanban, tareas y métricas de avance operativo.
              </p>
            </div>
          </div>
        )}

        {state === 'error' && (
          <div
            role="alert"
            aria-live="assertive"
            data-testid="ai-assistant-error"
            className="space-y-4 rounded-xl border border-status-danger/30 bg-status-danger-bg p-5 text-foreground"
          >
            <div className="flex items-start gap-3">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-status-danger"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-1 text-xs">
                <h4 className="text-sm font-bold text-status-danger">
                  No se pudo completar el análisis
                </h4>
                <p className="leading-relaxed text-foreground-secondary">{errorMessage}</p>
                {retryAfterSeconds !== null && retryAfterSeconds > 0 && (
                  <p className="font-medium text-status-danger">
                    Tiempo estimado de espera: {retryAfterSeconds} segundos.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cerrar
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => handleGenerate(focus)}
                data-testid="retry-ai-analysis-btn"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Reintentar
              </Button>
            </div>
          </div>
        )}

        {state === 'success' && analysis && (
          <div data-testid="ai-assistant-success" className="space-y-6">
            <aside
              role="note"
              data-testid="ai-assistant-disclaimer"
              aria-label="Descargo de responsabilidad de IA"
              className="rounded-xl border border-status-warning/30 bg-status-warning-bg p-4 text-foreground shadow-sm"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-status-warning"
                  aria-hidden="true"
                />
                <div className="space-y-1 text-xs">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-status-warning">
                    Aviso Académico Importante (IS488)
                  </h4>
                  <p className="font-semibold text-foreground">{analysis.meta.disclaimer}</p>
                  <p className="leading-relaxed text-foreground-secondary">
                    Las sugerencias generadas son exclusivamente recomendaciones operativas para
                    apoyar la organización del trabajo en equipo. La IA no tiene potestad evaluativa
                    ni reemplaza las revisiones o calificaciones oficiales del docente.
                  </p>
                </div>
              </div>
            </aside>

            <Card elevated data-testid="ai-progress-summary" className="space-y-2 p-4">
              <div className="flex items-center gap-2 text-foreground">
                <CheckCircle2 className="h-4 w-4 text-status-success" aria-hidden="true" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground-secondary">
                  Resumen del Progreso
                </h4>
              </div>
              <p className="whitespace-pre-line text-xs leading-relaxed text-foreground sm:text-sm">
                {analysis.analysis.progressSummary}
              </p>
            </Card>

            <section data-testid="ai-risk-signals" className="space-y-2">
              <div className="flex items-center gap-2 text-foreground">
                <AlertTriangle className="h-4 w-4 text-status-warning" aria-hidden="true" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground-secondary">
                  Señales de Riesgo ({analysis.analysis.riskSignals.length})
                </h4>
              </div>
              {analysis.analysis.riskSignals.length > 0 ? (
                <ul className="space-y-2">
                  {analysis.analysis.riskSignals.map((signal, index) => (
                    <li
                      key={index}
                      className="flex items-start gap-2.5 rounded-lg border border-status-danger/25 bg-status-danger-bg p-2.5 text-xs text-foreground"
                    >
                      <span className="font-bold text-status-danger">•</span>
                      <span className="leading-relaxed">{signal}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-border bg-surface-elevated p-2.5 text-xs italic text-foreground-secondary">
                  No se identificaron señales críticas de riesgo en las tareas activas en este
                  momento.
                </p>
              )}
            </section>

            <section data-testid="ai-next-steps" className="space-y-2">
              <div className="flex items-center gap-2 text-foreground">
                <ListOrdered className="h-4 w-4 text-primary" aria-hidden="true" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground-secondary">
                  Próximos Pasos Sugeridos ({analysis.analysis.nextSteps.length})
                </h4>
              </div>
              {analysis.analysis.nextSteps.length > 0 ? (
                <ol className="space-y-2">
                  {analysis.analysis.nextSteps.map((step, index) => (
                    <li
                      key={index}
                      className="flex items-start gap-2.5 rounded-lg border border-border bg-surface p-2.5 text-xs text-foreground shadow-sm"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-elevated text-[10px] font-bold text-foreground-secondary">
                        {index + 1}
                      </span>
                      <span className="pt-0.5 leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rounded-lg border border-border bg-surface-elevated p-2.5 text-xs italic text-foreground-secondary">
                  No hay pasos adicionales requeridos por ahora.
                </p>
              )}
            </section>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-[11px] text-foreground-muted">
              <div className="flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Modelo: {analysis.meta.model}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Generado: {formatGenerationDate(analysis.meta.generatedAt)}</span>
              </div>
            </footer>
          </div>
        )}
      </div>
    </Dialog>
  );
};
