import { useState } from "react";
import { api } from "../api";
import { useChat } from "../context/ChatContext";

/**
 * Two modes:
 *  - create:  no `chat` prop — name + member picker, creates a new group.
 *  - manage:  `chat` prop set — rename, add members, remove members (admin).
 */
const GroupChatModal = ({ chat = null, onClose }) => {
  const { setChats, setSelectedChat, setFetchAgain } = useChat();
  const [name, setName] = useState(chat?.chatName || "");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const isManage = Boolean(chat);
  const memberIds = new Set((chat?.users || []).map((u) => u._id));

  const runSearch = async (value) => {
    setSearch(value);
    if (!value.trim()) return setResults([]);
    try {
      setResults(await api.searchUsers(value.trim()));
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleSelect = (user) =>
    setSelected((prev) =>
      prev.some((u) => u._id === user._id)
        ? prev.filter((u) => u._id !== user._id)
        : [...prev, user]
    );

  const handleCreate = async () => {
    if (!name.trim()) return setError("Please enter a group name");
    if (selected.length < 2) return setError("Pick at least 2 members");
    setBusy(true);
    try {
      const created = await api.createGroup({
        name: name.trim(),
        userIds: selected.map((u) => u._id),
      });
      setChats((prev) => [created, ...prev]);
      setSelectedChat(created);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async () => {
    if (!name.trim()) return setError("Group name cannot be empty");
    setBusy(true);
    try {
      const updated = await api.renameGroup({ chatId: chat._id, chatName: name.trim() });
      setSelectedChat(updated);
      setFetchAgain((v) => !v);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async (user) => {
    try {
      const updated = await api.addToGroup({ chatId: chat._id, userId: user._id });
      setSelectedChat(updated);
      setFetchAgain((v) => !v);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRemove = async (user) => {
    try {
      const updated = await api.removeFromGroup({ chatId: chat._id, userId: user._id });
      setSelectedChat(updated);
      setFetchAgain((v) => !v);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isManage ? "Manage group" : "Create group chat"}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <label className="field-label">Group name</label>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Weekend Plans"
        />

        {isManage && (
          <>
            <label className="field-label">Members</label>
            <div className="chip-wrap">
              {chat.users.map((u) => (
                <span key={u._id} className="chip">
                  {u.name}
                  {u._id !== chat.groupAdmin?._id && (
                    <button onClick={() => handleRemove(u)} aria-label={`Remove ${u.name}`}>
                      ✕
                    </button>
                  )}
                </span>
              ))}
            </div>
          </>
        )}

        <label className="field-label">
          {isManage ? "Add members" : "Add members (min 2)"}
        </label>
        <input
          className="input"
          value={search}
          onChange={(e) => runSearch(e.target.value)}
          placeholder="Search users by name or email"
        />
        <div className="search-results">
          {results
            .filter((u) => !memberIds.has(u._id))
            .map((u) => {
              const picked = selected.some((s) => s._id === u._id);
              return (
                <button
                  key={u._id}
                  className={`search-result ${picked ? "picked" : ""}`}
                  onClick={() => (isManage ? handleAdd(u) : toggleSelect(u))}
                >
                  <img src={u.avatar} alt="" className="avatar-sm" />
                  <span>{u.name}</span>
                  <span className="result-action">
                    {isManage ? "Add" : picked ? "Added ✓" : "Add"}
                  </span>
                </button>
              );
            })}
        </div>

        {!isManage && selected.length > 0 && (
          <div className="chip-wrap">
            {selected.map((u) => (
              <span key={u._id} className="chip">
                {u.name}
                <button onClick={() => toggleSelect(u)} aria-label={`Remove ${u.name}`}>
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}

        {error && <div className="error-text">{error}</div>}

        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          {isManage ? (
            <button className="btn primary" onClick={handleRename} disabled={busy}>
              Save name
            </button>
          ) : (
            <button className="btn primary" onClick={handleCreate} disabled={busy}>
              {busy ? "Creating…" : "Create group"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default GroupChatModal;
