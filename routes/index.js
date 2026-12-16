let express = require("express");
let router = express.Router();
const { VERSAO_POLITICA } = require("../services/service.policy");

/* GET home page. */
router.get("/", function (req, res, next) {
	res.render("index", {
		title: "Saúde em Linhas",
		erro: null,
		resultado: null,
		versaoPolitica: VERSAO_POLITICA,
	});
});

router.get("/privacidade", function (req, res, next) {
	res.render("privacidade", {
		title: "Privacidade — Saúde em Linhas",
		versaoPolitica: VERSAO_POLITICA,
	});
});

router.get("/api", function (req, res, next) {
	res.send({
		endpoint: "/api",
		banco: "PostgreSQL",
		description: "API para o projeto Saúde em Linhas",
	});
});

module.exports = router;
