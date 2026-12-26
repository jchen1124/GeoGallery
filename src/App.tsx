import MapView from "./components/MapView";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import HomePage from "./components/HomePage";
import AdminDashboard from "./components/AdminDashboard";
import { ThemeProvider, createTheme } from '@mui/material/styles';
import "./styles/Global.css";
import { AuthProvider } from "./context/AuthContext";
import AlertProvider from "./components/Alert";

const theme = createTheme();

function App() {
  // return (
  //   <div style={{ width: "100%", height: "100%" }}>
  //     <MapView />
  //   </div>
  // );

  return(
    <ThemeProvider theme={theme}>
      <AuthProvider>
      <AlertProvider>
      <Router>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/map" element={<MapView />} />
          <Route path="/admin" element={<AdminDashboard />} />
        </Routes>
      </Router>
      </AlertProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}

export default App;
