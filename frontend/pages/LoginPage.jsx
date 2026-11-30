import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import Icon from "../components/Icon";
import myImage from "../assets/review-desk-black.svg";
import leftImg from "../assets/1060.jpg";
import { MdOutlineMailOutline } from "react-icons/md";
import { CiLock } from "react-icons/ci";
import { FaEye } from "react-icons/fa";
import { FaEyeSlash } from "react-icons/fa6";


export default function LoginPage() {
  const { login } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate("/");
    } catch (err) {
      setError(err.message || "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main
      className="login-screen d-flex flex-column flex-lg-row"
      style={{
        height: "100vh",
        overflow: "hidden",
        background: "#eef2f7"
      }}
    >

      {/* LEFT SIDE - FORM */}
      <div
        className="login-panel d-flex align-items-center justify-content-center">
        <div className="login-panel-child">

          {/* LOGO */}
          <div className="login-logo mb-4">
            <img src={myImage} alt="logo" width="150" height="35" />
          </div >

          {/* FORM */}
          <form className="auth-box login-panel-form" onSubmit={handleSubmit} autoComplete="off">

            <div className="title-login mb-4">
              <h2 style={{ fontWeight: "700", color: "#111827" }}>
                Login to your account
              </h2>
              <p style={{ color: "#6b7280", fontSize: "14px" }}>
                Please enter your credentials to continue
              </p>
            </div>

            {/* EMAIL */}
            <label className="field mb-3 w-100">
              <div
                className="input-box d-flex align-items-center"
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: "10px",
                  background: "#f9fafb"
                }}
              >
                <i><MdOutlineMailOutline /></i>

                <input
                  type="email"
                  className="w-100"
                  value={email}
                  placeholder="Email address"
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  style={{
                    border: "none",
                    outline: "none",
                    background: "transparent",
                    fontSize: "14px"
                  }}
                />
              </div>
            </label>

            {/* PASSWORD */}
            <label className="field mb-3 w-100">
              <div
                className="input-box d-flex align-items-center"
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: "10px",
                  // padding: "12px",
                  background: "#f9fafb"
                }}
              >
                <i><CiLock /></i>

                <input
                  type={showPassword ? "text" : "password"}
                  className="w-100"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  style={{
                    border: "none",
                    outline: "none",
                    background: "transparent",
                    fontSize: "14px"
                  }}
                />

                <i onClick={() => setShowPassword(!showPassword)}
                  style={{ cursor: "pointer", color: "#6b7280" }}
                >
                  {showPassword ? <FaEyeSlash /> : <FaEye />}
                </i>
              </div>
            </label>

            {/* Login failures (wrong password, server unreachable…) were set
                in state but never shown — the button just reset silently. */}
            {error && (
              <div className="login-error" role="alert">
                {error}
              </div>
            )}

            {/* BUTTON */}
            <button
              className="btn w-100"
              type="submit"
              disabled={loading}
              style={{
                padding: "12px",
                borderRadius: "10px",
                border: "none",
                fontWeight: "600",
                background: "linear-gradient(90deg, #2563eb, #1d4ed8)",
                color: "#fff",
                margin: "5px 0px 0px 0px"
              }}
            >
              {loading ? "Signing in…" : "Login"}
            </button>

          </form>
        </div>
      </div>

      {/* RIGHT SIDE - IMAGE */}
      <div className="login-visual d-none d-lg-flex align-items-center justify-content-center" style={{ width: "45%" }}>
        <img
          src={leftImg}
          alt="right image"
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover"
          }}
        />
      </div>
    </main>
  );
}