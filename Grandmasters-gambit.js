// Grandmasters-gambit.js

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*"
    }
});

const PORT = process.env.PORT || 3000;

// Serve your HTML file assets
app.use(express.static(__dirname));

// Route directly to your multiplayer HTML file layout
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "grandmaster's-gambit_multiplayer.html"));
});

// Volatile memory databases (resets when Render instance restarts)
// For permanent production down the line, you'd replace this array with MongoDB/PostgreSQL
let accountsDb = []; 
let globalPlayers = {};
let rooms = {};

// Server-side text-filtering engine to mirror client safety checks
function secureContentFilter(text) {
    let cleared = text.replace(/(https?:\/\/[^\s]+|www\.[^\s]+|\b[a-z0-9]+\.[a-z]{2,}\b)/gi, "[link censored]");
    if(/(.)\1{5,}/gi.test(cleared) || /(\b\w+\b)(?:\s+\1){3,}/gi.test(cleared)) {
        cleared = "[spam censored]";
    }
    return cleared;
}

io.on("connection", (socket) => {
    console.log("Player connected:", socket.id);

    globalPlayers[socket.id] = {
        name: "Player",
        room: null,
        isOwnerAccount: false
    };

    io.emit("playerCount", Object.keys(globalPlayers).length);

    // --- SECURE REGISTRATION & AUTHENTICATION HOOK ---
    socket.on("accountAuth", ({ type, username, password, currentXp, currentHistory }) => {
        const cleanUser = username.trim();
        
        // Strict guard block protecting the exclusive owner profile identifier
        if (cleanUser.toLowerCase() === "avid_nf" && username !== "Avid_NF") {
            return socket.emit("authResponse", { success: false, message: "Impersonation protection active." });
        }

        const existingAccount = accountsDb.find(acc => acc.username.toLowerCase() === cleanUser.toLowerCase());

        if (type === "register") {
            if (existingAccount) {
                return socket.emit("authResponse", { success: false, message: "Username already exists!" });
            }
            
            // Generate a fresh structural user data profile sheet
            const newProfile = {
                username: username, // Preserve casing
                password: password, // For simplicity; real apps should hash this
                xp: currentXp || 0,
                history: currentHistory || []
            };
            accountsDb.push(newProfile);
            
            globalPlayers[socket.id].name = username;
            globalPlayers[socket.id].isOwnerAccount = (username === "Avid_NF");
            
            socket.emit("authResponse", { success: true, username: username, xp: newProfile.xp, history: newProfile.history });
            io.to(socket.id).emit("systemMessage", "Account successfully registered to global cloud!");
        } 
        else if (type === "login") {
            if (!existingAccount || existingAccount.password !== password) {
                return socket.emit("authResponse", { success: false, message: "Invalid username or password configuration." });
            }
            
            globalPlayers[socket.id].name = existingAccount.username;
            globalPlayers[socket.id].isOwnerAccount = (existingAccount.username === "Avid_NF");
            
            socket.emit("authResponse", { success: true, username: existingAccount.username, xp: existingAccount.xp, history: existingAccount.history });
            io.to(socket.id).emit("systemMessage", `Logged in successfully. Welcome back, ${existingAccount.username}!`);
        }
    });

    // Cloud saving synchronization handshake
    socket.on("syncSaveCloud", ({ username, xp, history }) => {
        let account = accountsDb.find(acc => acc.username === username);
        if(account) {
            account.xp = xp;
            account.history = history;
        }
    });

    socket.on("setName", (name) => {
        if (globalPlayers[socket.id]) {
            // Intercept non-logged-in guest sessions attempting to spoof the owner brand tag
            if(name === "Avid_NF" && !globalPlayers[socket.id].isOwnerAccount) {
                name = "Guest_" + Math.floor(Math.random() * 9000);
            }
            globalPlayers[socket.id].name = name;
            io.emit("systemMessage", `${name} connected to the global portal.`);
        }
    });

    // --- DUAL-TAB SEGREGATED CHAT FLOWS ---
    socket.on("chatMessage", (data) => {
        if (!globalPlayers[socket.id]) return;
        
        let senderName = globalPlayers[socket.id].name;
        // Server-side enforcement ensuring standard sessions cannot fake the tag validation parameters
        if (senderName === "Avid_NF" && !globalPlayers[socket.id].isOwnerAccount) {
            senderName = "Guest_Spoofer";
        }

        io.emit("chatMessage", {
            sender: senderName,
            message: secureContentFilter(data.message)
        });
    });

    socket.on("roomChat", ({ roomId, message }) => {
        if (!globalPlayers[socket.id]) return;
        
        let senderName = globalPlayers[socket.id].name;
        if (senderName === "Avid_NF" && !globalPlayers[socket.id].isOwnerAccount) {
            senderName = "Guest_Spoofer";
        }

        io.to(roomId).emit("roomChatReceived", {
            sender: senderName,
            message: secureContentFilter(message)
        });
    });

    // --- PARTY HOST ROOM ARCHITECTURE ---
    socket.on("joinRoom", ({ roomId, name, preferredSide }) => {
        socket.join(roomId);
        globalPlayers[socket.id].room = roomId;
        globalPlayers[socket.id].name = name;

        if (!rooms[roomId]) {
            // First player creates the room and gets their absolute choice of side orientation
            const chosenSide = preferredSide || 'w';
            rooms[roomId] = {
                players: [socket.id],
                white: chosenSide === 'w' ? socket.id : null,
                black: chosenSide === 'b' ? socket.id : null,
                hostSideChoice: chosenSide
            };
            socket.emit("roomAssignedSide", chosenSide);
            io.to(roomId).emit("systemMessage", `Created party room: ${roomId}. Assigned Side: ${chosenSide === 'w' ? 'White' : 'Black'}. Waiting for opponent...`);
        } 
        else if (rooms[roomId].players.length < 2) {
            // Second player slots cleanly into whatever side remains vacant
            rooms[roomId].players.push(socket.id);
            
            let assignedSide = rooms[roomId].hostSideChoice === 'w' ? 'b' : 'w';
            if (assignedSide === 'w') {
                rooms[roomId].white = socket.id;
            } else {
                rooms[roomId].black = socket.id;
            }
            
            socket.emit("roomAssignedSide", assignedSide);
            io.to(roomId).emit("systemMessage", `${name} connected to match instance! Side: ${assignedSide === 'w' ? 'White' : 'Black'}. Match starting...`);
        } 
        else {
            io.to(socket.id).emit("systemMessage", "This party room is currently full!");
        }
    });

    socket.on("playerMove", ({ roomId, move }) => {
        socket.to(roomId).emit("opponentMove", move);
    });

    socket.on("requestRestart", (roomId) => {
        io.to(roomId).emit("syncRestart");
        io.to(roomId).emit("systemMessage", "The system board state was reset by the room host.");
    });

    socket.on("playerResign", (roomId) => {
        socket.to(roomId).emit("opponentResigned");
    });

    socket.on("disconnect", () => {
        const player = globalPlayers[socket.id];
        
        if (player) {
            const roomId = player.room;
            if (roomId && rooms[roomId]) {
                io.to(roomId).emit("systemMessage", `${player.name} abandoned the match.`);
                rooms[roomId].players = rooms[roomId].players.filter(id => id !== socket.id);
                if (rooms[roomId].players.length === 0) {
                    delete rooms[roomId];
                }
            }

            io.emit("systemMessage", `${player.name} disconnected.`);
            delete globalPlayers[socket.id];
            io.emit("playerCount", Object.keys(globalPlayers).length);
        }
        console.log("Disconnected:", socket.id);
    });
});

server.listen(PORT, () => {
    console.log(`Grandmaster's Gambit server running!`);
    console.log(`Open: http://localhost:${PORT}`);
});
