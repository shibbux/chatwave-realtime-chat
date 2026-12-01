import { createContext, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getStoredUser, storeUser } from "../api";
import { connectSocket, disconnectSocket } from "../socket";

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => getStoredUser());
  const navigate = useNavigate();

  useEffect(() => {
    if (user?.token) connectSocket(user.token);
  }, [user]);

  const login = (userData) => {
    storeUser(userData);
    setUser(userData);
    connectSocket(userData.token);
    navigate("/chats");
  };

  const logout = () => {
    storeUser(null);
    setUser(null);
    disconnectSocket();
    navigate("/");
  };

  return (
    <AuthContext.Provider value={{ user, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
