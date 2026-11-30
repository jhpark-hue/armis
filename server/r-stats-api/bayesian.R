# Bayesian Statistics Module for R Statistics API
# Supports: Bayesian Regression, Parameter Inference, Posterior Analysis

library(coda)

# Note: For full Bayesian analysis, packages like brms, rstan, or rstanarm 
# would be ideal but require Stan. This implementation uses simplified 
# approaches that work without additional dependencies.

# Bayesian Linear Regression using Gibbs Sampling
perform_bayesian_regression <- function(data, target, predictors = NULL, 
                                         priors = NULL, iterations = 2000, 
                                         chains = 4, warmup = NULL) {
  df <- json_to_dataframe(data)
  
  if (is.null(predictors)) {
    predictors <- setdiff(names(df), target)
    predictors <- predictors[sapply(df[predictors], is.numeric)]
  }
  
  validate_columns(df, c(target, predictors))
  
  # Prepare data
  y <- as.numeric(df[[target]])
  X <- as.matrix(df[predictors])
  
  # Remove missing values
  complete_idx <- complete.cases(cbind(y, X))
  y <- y[complete_idx]
  X <- X[complete_idx, , drop = FALSE]
  
  n <- length(y)
  p <- ncol(X)
  
  if (n < p + 5) {
    stop("Insufficient observations for the number of predictors")
  }
  
  # Add intercept
  X <- cbind(1, X)
  p <- ncol(X)
  
  # Set warmup
  warmup <- warmup %||% (iterations / 2)
  
  # Prior hyperparameters (weakly informative)
  if (is.null(priors)) {
    priors <- list(
      beta_prior_mean = rep(0, p),
      beta_prior_var = rep(10^2, p),  # Weak prior variance
      sigma2_prior_shape = 0.001,
      sigma2_prior_rate = 0.001
    )
  }
  
  # Gibbs Sampler implementation
  gibbs_samples <- gibbs_sampler_regression(
    y = y, X = X, 
    iterations = iterations,
    warmup = warmup,
    priors = priors
  )
  
  # Calculate posterior summaries
  beta_samples <- gibbs_samples$beta
  sigma2_samples <- gibbs_samples$sigma2
  
  # Posterior means and credible intervals
  posterior_summary <- list()
  predictor_names <- c("(Intercept)", predictors)
  
  for (i in 1:p) {
    samples <- beta_samples[, i]
    posterior_summary[[predictor_names[i]]] <- list(
      mean = mean(samples),
      sd = sd(samples),
      median = median(samples),
      ci_2.5 = quantile(samples, 0.025)[[1]],
      ci_97.5 = quantile(samples, 0.975)[[1]],
      significant = !(quantile(samples, 0.025) < 0 && quantile(samples, 0.975) > 0)
    )
  }
  
  # Sigma posterior
  sigma_summary <- list(
    mean = mean(sqrt(sigma2_samples)),
    sd = sd(sqrt(sigma2_samples)),
    median = median(sqrt(sigma2_samples)),
    ci_2.5 = quantile(sqrt(sigma2_samples), 0.025)[[1]],
    ci_97.5 = quantile(sqrt(sigma2_samples), 0.975)[[1]]
  )
  
  # Model diagnostics
  # Effective sample size approximation
  ess_beta <- apply(beta_samples, 2, function(x) {
    acf_vals <- acf(x, lag.max = 50, plot = FALSE)$acf
    n_eff <- length(x) / (1 + 2 * sum(acf_vals[-1]))
    max(1, n_eff)
  })
  
  # R-squared (Bayesian)
  y_pred <- X %*% colMeans(beta_samples)
  ss_res <- sum((y - y_pred)^2)
  ss_tot <- sum((y - mean(y))^2)
  r_squared <- 1 - ss_res / ss_tot
  
  # DIC approximation
  log_lik <- sapply(1:nrow(beta_samples), function(i) {
    pred <- X %*% beta_samples[i,]
    sum(dnorm(y, pred, sqrt(sigma2_samples[i]), log = TRUE))
  })
  
  deviance <- -2 * log_lik
  mean_deviance <- mean(deviance)
  deviance_at_mean <- -2 * sum(dnorm(y, y_pred, mean(sqrt(sigma2_samples)), log = TRUE))
  p_dic <- mean_deviance - deviance_at_mean
  dic <- mean_deviance + p_dic
  
  list(
    model_type = "bayesian_linear_regression",
    n_observations = n,
    n_predictors = p - 1,
    iterations = iterations,
    warmup = warmup,
    posterior = posterior_summary,
    sigma = sigma_summary,
    diagnostics = list(
      r_squared = r_squared,
      dic = dic,
      effective_sample_size = as.list(ess_beta)
    ),
    priors_used = list(
      beta_prior = "Normal(0, 10)",
      sigma2_prior = "InverseGamma(0.001, 0.001)"
    )
  )
}

# Gibbs Sampler for Bayesian Linear Regression
gibbs_sampler_regression <- function(y, X, iterations, warmup, priors) {
  n <- length(y)
  p <- ncol(X)
  
  # Initialize
  beta <- solve(t(X) %*% X) %*% t(X) %*% y  # OLS estimate
  sigma2 <- var(y - X %*% beta)
  
  # Prior parameters
  beta0 <- priors$beta_prior_mean
  V0 <- diag(priors$beta_prior_var)
  a0 <- priors$sigma2_prior_shape
  b0 <- priors$sigma2_prior_rate
  
  # Storage
  beta_samples <- matrix(0, nrow = iterations - warmup, ncol = p)
  sigma2_samples <- numeric(iterations - warmup)
  
  # Precompute
  XtX <- t(X) %*% X
  Xty <- t(X) %*% y
  V0_inv <- solve(V0)
  
  sample_idx <- 0
  
  for (iter in 1:iterations) {
    # Sample beta | sigma2, y
    V_n <- solve(V0_inv + XtX / sigma2)
    beta_n <- V_n %*% (V0_inv %*% beta0 + Xty / sigma2)
    beta <- mvrnorm_simple(beta_n, V_n)
    
    # Sample sigma2 | beta, y
    residuals <- y - X %*% beta
    a_n <- a0 + n / 2
    b_n <- b0 + sum(residuals^2) / 2
    sigma2 <- 1 / rgamma(1, a_n, b_n)
    
    # Store after warmup
    if (iter > warmup) {
      sample_idx <- sample_idx + 1
      beta_samples[sample_idx, ] <- beta
      sigma2_samples[sample_idx] <- sigma2
    }
  }
  
  list(beta = beta_samples, sigma2 = sigma2_samples)
}

# Simple multivariate normal sampling (without MASS package)
mvrnorm_simple <- function(mu, Sigma) {
  p <- length(mu)
  L <- chol(Sigma)
  z <- rnorm(p)
  mu + t(L) %*% z
}

# Bayesian Parameter Inference
perform_bayesian_inference <- function(data, parameter = "mean", 
                                        prior_type = "normal", 
                                        prior_params = NULL) {
  df <- json_to_dataframe(data)
  
  # Get numeric columns
  numeric_cols <- names(df)[sapply(df, is.numeric)]
  if (length(numeric_cols) == 0) {
    stop("No numeric columns found in data")
  }
  
  # Use first numeric column if not specified
  values <- as.numeric(df[[numeric_cols[1]]])
  values <- values[!is.na(values)]
  n <- length(values)
  
  # Default prior parameters
  if (is.null(prior_params)) {
    prior_params <- list(
      mean = 0,
      sd = 10,
      shape = 1,
      rate = 1
    )
  }
  
  result <- switch(parameter,
    "mean" = {
      # Inference for mean with known/estimated variance
      sample_mean <- mean(values)
      sample_var <- var(values)
      
      # Prior
      mu0 <- prior_params$mean %||% 0
      tau0_sq <- (prior_params$sd %||% 10)^2
      
      # Posterior (conjugate normal-normal)
      tau_n_sq <- 1 / (1/tau0_sq + n/sample_var)
      mu_n <- tau_n_sq * (mu0/tau0_sq + n*sample_mean/sample_var)
      
      # Generate posterior samples
      posterior_samples <- rnorm(10000, mu_n, sqrt(tau_n_sq))
      
      list(
        parameter = "mean",
        prior = list(type = "Normal", mean = mu0, sd = sqrt(tau0_sq)),
        posterior = list(
          mean = mu_n,
          sd = sqrt(tau_n_sq),
          ci_95 = c(qnorm(0.025, mu_n, sqrt(tau_n_sq)), 
                   qnorm(0.975, mu_n, sqrt(tau_n_sq))),
          samples = as.list(posterior_samples[1:100])  # First 100 for illustration
        ),
        likelihood = list(
          sample_mean = sample_mean,
          sample_sd = sqrt(sample_var),
          n = n
        ),
        bayes_factor_vs_zero = exp(dnorm(0, mu_n, sqrt(tau_n_sq), log = TRUE) - 
                                   dnorm(mu_n, mu_n, sqrt(tau_n_sq), log = TRUE))
      )
    },
    "proportion" = {
      # Inference for proportion (Beta-Binomial)
      successes <- sum(values > 0)
      trials <- n
      
      # Beta prior
      alpha0 <- prior_params$alpha %||% 1
      beta0 <- prior_params$beta %||% 1
      
      # Posterior
      alpha_n <- alpha0 + successes
      beta_n <- beta0 + trials - successes
      
      posterior_samples <- rbeta(10000, alpha_n, beta_n)
      
      list(
        parameter = "proportion",
        prior = list(type = "Beta", alpha = alpha0, beta = beta0),
        posterior = list(
          mean = alpha_n / (alpha_n + beta_n),
          mode = (alpha_n - 1) / (alpha_n + beta_n - 2),
          ci_95 = c(qbeta(0.025, alpha_n, beta_n), qbeta(0.975, alpha_n, beta_n)),
          samples = as.list(posterior_samples[1:100])
        ),
        data = list(
          successes = successes,
          trials = trials,
          sample_proportion = successes / trials
        )
      )
    },
    "variance" = {
      # Inference for variance (Inverse-Gamma)
      sample_var <- var(values)
      
      # Prior (Inverse-Gamma)
      a0 <- prior_params$shape %||% 0.001
      b0 <- prior_params$rate %||% 0.001
      
      # Posterior
      a_n <- a0 + n/2
      b_n <- b0 + sum((values - mean(values))^2)/2
      
      # Samples from inverse gamma
      posterior_samples <- 1/rgamma(10000, a_n, b_n)
      
      list(
        parameter = "variance",
        prior = list(type = "InverseGamma", shape = a0, rate = b0),
        posterior = list(
          mean = mean(posterior_samples),
          median = median(posterior_samples),
          ci_95 = quantile(posterior_samples, c(0.025, 0.975)),
          samples = as.list(posterior_samples[1:100])
        ),
        data = list(
          sample_variance = sample_var,
          n = n
        )
      )
    },
    {
      stop(paste("Unknown parameter type:", parameter))
    }
  )
  
  result
}

# Posterior Distribution Analysis
analyze_posterior <- function(samples, credible_interval = 0.95) {
  if (is.list(samples) && !is.data.frame(samples)) {
    samples <- unlist(samples)
  }
  samples <- as.numeric(samples)
  samples <- samples[!is.na(samples)]
  
  if (length(samples) < 100) {
    stop("Need at least 100 posterior samples for reliable analysis")
  }
  
  alpha <- 1 - credible_interval
  
  # Basic statistics
  stats <- list(
    mean = mean(samples),
    median = median(samples),
    mode = density(samples)$x[which.max(density(samples)$y)],
    sd = sd(samples),
    var = var(samples),
    skewness = (mean((samples - mean(samples))^3)) / (sd(samples)^3),
    kurtosis = (mean((samples - mean(samples))^4)) / (sd(samples)^4) - 3
  )
  
  # Credible intervals
  equal_tailed_ci <- quantile(samples, c(alpha/2, 1 - alpha/2))
  
  # Highest Density Interval (HDI) - simplified
  sorted_samples <- sort(samples)
  n <- length(sorted_samples)
  interval_width <- round(credible_interval * n)
  
  min_width <- Inf
  hdi_lower <- sorted_samples[1]
  hdi_upper <- sorted_samples[interval_width]
  
  for (i in 1:(n - interval_width)) {
    width <- sorted_samples[i + interval_width] - sorted_samples[i]
    if (width < min_width) {
      min_width <- width
      hdi_lower <- sorted_samples[i]
      hdi_upper <- sorted_samples[i + interval_width]
    }
  }
  
  # MCMC diagnostics
  # Effective sample size
  acf_vals <- acf(samples, lag.max = min(length(samples)/2, 100), plot = FALSE)$acf
  ess <- length(samples) / (1 + 2 * sum(acf_vals[-1][acf_vals[-1] > 0]))
  ess <- max(1, ess)
  
  # Monte Carlo standard error
  mcse <- sd(samples) / sqrt(ess)
  
  # Geweke diagnostic (compare first 10% to last 50%)
  n_samples <- length(samples)
  first_portion <- samples[1:round(0.1 * n_samples)]
  last_portion <- samples[round(0.5 * n_samples):n_samples]
  geweke_z <- (mean(first_portion) - mean(last_portion)) / 
              sqrt(var(first_portion)/length(first_portion) + 
                   var(last_portion)/length(last_portion))
  
  list(
    n_samples = length(samples),
    statistics = stats,
    credible_intervals = list(
      level = credible_interval,
      equal_tailed = list(
        lower = equal_tailed_ci[[1]],
        upper = equal_tailed_ci[[2]]
      ),
      hdi = list(
        lower = hdi_lower,
        upper = hdi_upper
      )
    ),
    diagnostics = list(
      effective_sample_size = ess,
      monte_carlo_se = mcse,
      geweke_z = geweke_z,
      geweke_converged = abs(geweke_z) < 1.96
    ),
    probability_positive = mean(samples > 0),
    probability_negative = mean(samples < 0)
  )
}
