import { Component } from 'react';

/** Keeps one failing page from blanking the whole app. */
export default class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('MedGraph page failed', error, info); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="card" style={{ maxWidth: 560 }}>
        <div className="body">
          <h2>This page could not be shown</h2>
          <p style={{ color: 'var(--muted)' }}>{String(this.state.error.message)}</p>
          <button className="btn primary" onClick={() => this.setState({ error: null })}>Try again</button>
        </div>
      </section>
    );
  }
}
