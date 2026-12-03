/**
 * Catches a render crash below it, reports it (when crash reporting is on) and
 * shows a fallback instead of a white screen. `reset` clears the error and
 * mounts the children again from scratch.
 */
import React from 'react';
import { reportError } from './sentry';

export interface CrashFallbackProps {
    error: unknown;
    reset: () => void;
}

interface CrashBoundaryProps {
    /** Names the boundary in the report, so an outer catch can be told from an inner one. */
    name: string;
    fallback: React.ComponentType<CrashFallbackProps>;
    children: React.ReactNode;
}

interface CrashBoundaryState {
    error: unknown;
    hasError: boolean;
    /** Bumped on reset so the subtree remounts rather than re-renders its broken state. */
    generation: number;
}

export class CrashBoundary extends React.Component<CrashBoundaryProps, CrashBoundaryState> {
    state: CrashBoundaryState = { error: null, hasError: false, generation: 0 };

    static getDerivedStateFromError(error: unknown): Partial<CrashBoundaryState> {
        return { error, hasError: true };
    }

    componentDidCatch(error: unknown, info: React.ErrorInfo): void {
        reportError(error, info?.componentStack, this.props.name);
    }

    reset = (): void => {
        this.setState((state) => ({ error: null, hasError: false, generation: state.generation + 1 }));
    };

    render(): React.ReactNode {
        if (this.state.hasError) {
            const Fallback = this.props.fallback;
            return <Fallback error={this.state.error} reset={this.reset} />;
        }
        return <React.Fragment key={this.state.generation}>{this.props.children}</React.Fragment>;
    }
}

export default CrashBoundary;
