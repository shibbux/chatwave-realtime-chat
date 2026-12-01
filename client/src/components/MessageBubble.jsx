const MessageBubble = ({ message, isOwn, showSender }) => {
  const time = new Date(message.createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div className={`bubble-row ${isOwn ? "own" : ""}`}>
      <div className={`bubble ${isOwn ? "own" : ""}`}>
        {showSender && !isOwn && (
          <div className="bubble-sender">{message.sender?.name}</div>
        )}
        <div className="bubble-content">{message.content}</div>
        <div className="bubble-time">{time}</div>
      </div>
    </div>
  );
};

export default MessageBubble;
