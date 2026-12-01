const TypingIndicator = ({ name }) => (
  <div className="typing-indicator" aria-live="polite">
    <span className="typing-dots">
      <span />
      <span />
      <span />
    </span>
    <span className="typing-text">{name ? `${name} is typing…` : "typing…"}</span>
  </div>
);

export default TypingIndicator;
